/** Перестроение старого кэша восстанавливает generic-параметры и их области. */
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

const LEGACY_TYPE_PARAMETER_CACHE_VERSION = 33;

it("reparses cached generic parameters and preserves separate targets in SQLite", async (test) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "type-parameter-cache-"),
  );

  const root = path.join(directory, "source");
  const previousDirectory = process.cwd();
  const previousJobs = process.env.FILEGRAPH_JOBS;

  const source = `export class LRUCache<K, T> {
  entries = new Map<K, T>();
  get(key: K): T | undefined { return this.entries.get(key); }
}
export function last<T>(values: T[]): T | undefined {
  return values.at(-1);
}`;

  fs.mkdirSync(root);

  fs.symlinkSync(
    path.join(previousDirectory, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );

  fs.writeFileSync(path.join(root, "entry.ts"), source);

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
      "type-parameter-cache",
      { writeCatalog: false, blame: false },
    );

  const database = path.join(
    directory,
    ".SymbolTrail/db/type-parameter-cache/index.sqlite",
  );

  await build();
  const db = openIndex(database);

  try {
    const snapshot = readRepo(db, "app");
    const parsed = readParsedFiles(db, "app");
    const cached = parsed.get("entry.ts");

    assert.ok(snapshot);
    assert.ok(cached);

    const parameters = cached.facts.filter(
      (fact) =>
        fact.role === "decl" &&
        fact.declKind === "type-parameter" &&
        (fact.name === "K" || fact.name === "T"),
    );

    assert.equal(parameters.length, 3);

    const symbols = new Set(parameters.map((fact) => fact.symbol));

    cached.facts = cached.facts.filter((fact) => !symbols.has(fact.symbol));

    if (cached.scopes)
      cached.scopes.bindings = cached.scopes.bindings.map((binding) =>
        binding.symbol && symbols.has(binding.symbol)
          ? { ...binding, symbol: undefined }
          : binding,
      );

    const facts = snapshot.factsMap["entry.ts"]!.facts.filter(
      (fact) => !symbols.has(fact.symbol),
    ).map((fact) => {
      if (!fact.origin?.symbol || !symbols.has(fact.origin.symbol)) return fact;

      const { origin, originResolution, ...unresolved } = fact;

      return unresolved;
    });

    writeRepo(
      db,
      "app",
      {
        ...snapshot,
        syntax: Object.fromEntries(parsed),
        factsMap: { "entry.ts": { facts } },
      },
      snapshot.meta,
    );

    db.prepare("UPDATE file_parse SET version = ? WHERE repo = ?").run(
      LEGACY_TYPE_PARAMETER_CACHE_VERSION,
      "app",
    );

    assert.equal(
      readFactsMap(db, "app")["entry.ts"]!.facts.some(
        (fact) => fact.role === "decl" && symbols.has(fact.symbol),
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
    const facts = readFactsMap(updated, "app")["entry.ts"]!.facts;

    const cache = facts.find(
      (fact) => fact.role === "decl" && fact.name === "LRUCache",
    );

    const last = facts.find(
      (fact) => fact.role === "decl" && fact.name === "last",
    );

    assert.ok(cache);
    assert.ok(last);

    const key = facts.find(
      (fact) =>
        fact.role === "decl" &&
        fact.name === "K" &&
        fact.parent === cache.symbol,
    );

    const cacheValue = facts.find(
      (fact) =>
        fact.role === "decl" &&
        fact.name === "T" &&
        fact.parent === cache.symbol,
    );

    const lastValue = facts.find(
      (fact) =>
        fact.role === "decl" &&
        fact.name === "T" &&
        fact.parent === last.symbol,
    );

    assert.ok(key?.symbol);
    assert.ok(cacheValue?.symbol);
    assert.ok(lastValue?.symbol);
    assert.notEqual(cacheValue.symbol, lastValue.symbol);

    const references = facts.filter(
      (fact) =>
        fact.role === "type" && (fact.name === "K" || fact.name === "T"),
    );

    assert.equal(references.length, 6);

    for (const reference of references) {
      const declaration =
        reference.name === "K"
          ? key
          : reference.name_start! < source.indexOf("export function last")
            ? cacheValue
            : lastValue;

      assert.deepEqual(reference.origin, {
        file: "entry.ts",
        symbol: declaration.symbol,
      });

      assert.equal(reference.originResolution?.target, "contract");
    }

    const syntax = readParsedFiles(updated, "app").get("entry.ts");

    assert.ok(syntax);

    for (const declaration of [key, cacheValue, lastValue]) {
      assert.equal(declaration.declKind, "type-parameter");

      assert.ok(
        syntax.facts.some(
          (fact) =>
            fact.symbol === declaration.symbol &&
            fact.declKind === "type-parameter",
        ),
      );

      assert.ok(
        syntax.scopes?.bindings.some(
          (binding) =>
            binding.symbol === declaration.symbol && binding.space === "type",
        ),
      );
    }

    const versions = updated
      .prepare("SELECT version FROM file_parse WHERE repo = ? ORDER BY file")
      .all("app") as { version: number }[];

    assert.equal(versions.length, 1);

    assert.ok(
      versions.every(
        (row) => row.version > LEGACY_TYPE_PARAMETER_CACHE_VERSION,
      ),
    );

    assert.equal(fs.readFileSync(path.join(root, "entry.ts"), "utf8"), source);
  }

  finally {
    updated.close();
  }
});
