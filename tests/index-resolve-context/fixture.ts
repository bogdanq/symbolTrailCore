/** Независимый потребитель, внешняя запись и неизменённые библиотечные вызовы. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { runIndex } from "../../src/code-index/run/pipeline/index.ts";
import { openIndexRead, readFactsMap } from "../../src/sqlite/store.ts";
import { withOutputSink } from "../../src/cli/output.ts";

export function fixture(test: TestContext, extension: string, jobs: number) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "resolve-context-"));
  const root = path.join(directory, "source");
  const variables = ["FILEGRAPH_JOBS", "FILEGRAPH_TSC_SCHEDULE"];

  const previous = variables.map((name) => [name, process.env[name]] as const);

  const entry = `entry.${extension}`;
  const entrySource = `import { obj } from './provider.${extension}';\nexport function entry() { obj.run(); }`;

  const files = {
    [`provider.${extension}`]:
      "export function first() {}\nexport function second() {}\nexport const obj = { run: first };",
    [`stable.${extension}`]:
      "export function stable() { return Math.max(1, 2); }",
    [entry]: entrySource,
  };

  fs.mkdirSync(root);

  for (const [file, source] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, file), source);
  }

  const mutator = path.join(directory, "mutator");
  fs.mkdirSync(mutator);

  fs.writeFileSync(
    path.join(mutator, `writer.${extension}`),
    `import { obj, second } from '../source/provider.${extension}';\nobj.run = second;`,
  );

  test.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];

      else process.env[name] = value;
    }

    fs.rmSync(directory, { recursive: true, force: true });
  });

  process.env.FILEGRAPH_JOBS = String(jobs);
  process.env.FILEGRAPH_TSC_SCHEDULE = "files";

  const roots = [
    { name: "app", path: root },
    { name: "mutator", path: mutator },
  ];

  const database = (world = "incremental") =>
    path.join(
      directory,
      ".SymbolTrail/db",
      world,
      "index.sqlite",
    );

  return {
    roots,
    entry,
    database,
    change() {
      fs.writeFileSync(
        path.join(root, entry),
        `${entrySource}\nexport const revision = 2;`,
      );
    },
    async build(world = "incremental") {
      const output: string[] = [];

      await withOutputSink(
        (chunk) => output.push(chunk.text),
        () =>
          runIndex(
            roots,
            world,
            {
              cwd: directory,
              writeCatalog: false,
              blame: false,
              vectors: false,
            },
          ),
      );

      return output.join("");
    },
  };
}

export function storedFacts(database: string, repo = "app") {
  const db = openIndexRead(database);

  try {
    return readFactsMap(db, repo);
  }

  finally {
    db.close();
  }
}

export function assertPropertyBinding(
  facts: ReturnType<typeof storedFacts>,
  entry: string,
): void {
  const call = facts[entry]?.facts.find(
    (fact) => fact.role === "call" && fact.name === "run",
  );

  assert.ok(call);
  assert.equal(call.originResolution?.target, "binding");
  assert.ok(call.origin?.file.startsWith("provider."));
}
