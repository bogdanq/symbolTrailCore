/** Обычная индексация обновляет старый кэш enum без изменения исходных файлов. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildAndWrite } from "../src/code-index/run/pipeline/index.ts";
import {
  openIndex,
  readFactsMap,
  readParsedFiles,
  readRepo,
  writeRepo,
} from "../src/sqlite/store.ts";

const LEGACY_ENUM_CACHE_VERSION = 32;

it("reparses cached enum members and republishes exact origins without source changes", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "enum-cache-"));
  const root = path.join(directory, "source");
  const previousDirectory = process.cwd();
  const previousJobs = process.env.FILEGRAPH_JOBS;
  const provider = "export enum Operation { InsertBefore }";

  const entry =
    'import { Operation } from "./operations";\nOperation.InsertBefore;';

  fs.mkdirSync(root);

  fs.symlinkSync(
    path.join(previousDirectory, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );

  fs.writeFileSync(path.join(root, "operations.ts"), provider);
  fs.writeFileSync(path.join(root, "entry.ts"), entry);

  test.after(() => {
    process.chdir(previousDirectory);

    if (previousJobs === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previousJobs;

    fs.rmSync(directory, { recursive: true, force: true });
  });

  test.mock.method(
    console,
    "log",
    () => {},
  );

  test.mock.method(
    process.stderr,
    "write",
    () => true,
  );

  process.chdir(directory);
  process.env.FILEGRAPH_JOBS = "1";

  const build = () =>
    buildAndWrite(
      [{ name: "app", path: root }],
      "enum-cache",
      { writeCatalog: false, blame: false },
    );

  const database = path.join(
    directory,
    ".SymbolTrail/db/enum-cache/index.sqlite",
  );

  await build();
  const db = openIndex(database);

  try {
    const snapshot = readRepo(db, "app");
    const parsed = readParsedFiles(db, "app");
    const cached = parsed.get("operations.ts");

    assert.ok(snapshot);
    assert.ok(cached);

    const member = cached.facts.find(
      (fact) => fact.role === "decl" && fact.name === "InsertBefore",
    );

    assert.ok(member);

    const start = provider.indexOf("InsertBefore");

    cached.facts = cached.facts.map((fact) =>
      fact === member
        ? {
            role: "ref",
            name: fact.name,
            symbol: "operations.ts///InsertBefore/ref",
            line: fact.line,
            parent: fact.parent,
            name_start: start,
            name_end: start + fact.name.length,
            access: "read",
          }
        : fact,
    );

    if (cached.scopes)
      cached.scopes.bindings = cached.scopes.bindings.filter(
        (binding) => binding.name !== "InsertBefore",
      );

    writeRepo(
      db,
      "app",
      {
        ...snapshot,
        syntax: Object.fromEntries(parsed),
        factsMap: Object.fromEntries(
          [...parsed].map(([file, syntax]) => [file, { facts: syntax.facts }]),
        ),
      },
      snapshot.meta,
    );

    db.prepare("UPDATE file_parse SET version = ? WHERE repo = ?").run(
      LEGACY_ENUM_CACHE_VERSION,
      "app",
    );

    assert.equal(
      readFactsMap(db, "app")["operations.ts"]!.facts.some(
        (fact) => fact.role === "decl" && fact.name === "InsertBefore",
      ),
      false,
    );
  }

  finally {
    db.close();
  }

  await build();

  const updated = openIndex(database);

  try {
    const facts = readFactsMap(updated, "app");

    const member = facts["operations.ts"]!.facts.find(
      (fact) => fact.role === "decl" && fact.name === "InsertBefore",
    );

    const reference = facts["entry.ts"]!.facts.find(
      (fact) => fact.role === "ref" && fact.name === "InsertBefore",
    );

    assert.ok(member?.symbol);

    assert.deepEqual(reference?.origin, {
      file: "operations.ts",
      symbol: member.symbol,
    });

    assert.deepEqual(reference?.originResolution, {
      source: "typescript",
      target: "binding",
    });

    const syntax = readParsedFiles(updated, "app").get("operations.ts");

    assert.ok(
      syntax?.facts.some(
        (fact) => fact.role === "decl" && fact.name === "InsertBefore",
      ),
    );

    const versions = updated
      .prepare("SELECT version FROM file_parse WHERE repo = ? ORDER BY file")
      .all("app") as { version: number }[];

    assert.equal(versions.length, 2);

    assert.ok(versions.every((row) => row.version > LEGACY_ENUM_CACHE_VERSION));

    assert.equal(
      fs.readFileSync(path.join(root, "operations.ts"), "utf8"),
      provider,
    );

    assert.equal(fs.readFileSync(path.join(root, "entry.ts"), "utf8"), entry);
  }

  finally {
    updated.close();
  }
});
