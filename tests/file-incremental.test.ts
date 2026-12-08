/** Файловый инкремент: сырой кэш, полный конус и эквивалентность чистой сборке. */
import { encodeParsedFile } from "../src/sqlite/parse-codec.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../src/code-index/file-graph/index.ts";
import { buildRepoIndex } from "../src/code-index/file-graph/repo/repo-index.ts";
import { buildFactsMaps } from "../src/code-index/fact-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import {
  buildSnapshotWork,
  stampCrossRepoOnWorks,
} from "../src/code-index/run/snapshot/index.ts";
import { persistRoot } from "../src/code-index/run/pipeline/persist.ts";
import { graphFromMaps, indexFromMaps } from "../src/mcp-graph/load.ts";
import { runCardTool } from "../src/mcp-graph/dispatch.ts";
import {
  openIndex,
  openIndexRead,
  readFactsMap,
  readParsedFiles,
  readRepo,
  readFileSkeleton,
  type IndexDb,
  type RepoSnapshot,
} from "../src/sqlite/store.ts";

function comparable(snapshot: RepoSnapshot) {
  return {
    files: Object.keys(snapshot.fileMap)
      .sort()
      .map((id) => {
        const file = snapshot.fileMap[id]!;

        return {
          id,
          exports: file.exports,
          out: [...file.out].sort((a, b) =>
            JSON.stringify(a).localeCompare(JSON.stringify(b)),
          ),
        };
      }),
    facts: Object.fromEntries(
      Object.entries(snapshot.factsMap)
        .filter(([, group]) => group.facts.length)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([id, group]) => [
          id,
          group.facts.map((fact) => {
            if (!fact.lib) return fact;

            const { i, ...lib } = fact.lib;

            return {
              ...fact,
              lib: {
                ...lib,
                signature:
                  i == null ? undefined : snapshot.libs?.[i]?.signature,
              },
            };
          }),
        ]),
    ),
  };
}

async function save(
  root: string,
  db: IndexDb,
  dbPath: string,
  name = "app",
  counts?: { parse: number; types: number },
) {
  const work = await buildSnapshotWork({
    path: root,
    name,
    dbPath,
    onParse: (_done, total) => {
      if (counts) counts.parse = total;
    },
    onTypes: (phase) => {
      if (counts && phase === "start") counts.types++;
    },
  });

  await persistRoot(
    db,
    name,
    root,
    work.fileMap,
    null,
    { path: root, name },
    undefined,
    work.factsMap,
    {
      quiet: work.quiet,
      plan: work.plan ?? undefined,
      git: work.git,
      syntax: work.syntax,
    },
  );

  return work;
}

async function assertClean(root: string, db: IndexDb, reference: IndexDb) {
  const graph = buildFileGraph(root, createJavascriptPack(root));

  await persistRoot(
    reference,
    "app",
    root,
    graph.fileMap,
    null,
    { path: root },
    undefined,
    undefined,
    { rebuild: true },
  );

  assert.deepEqual(
    comparable(readRepo(db, "app")!),
    comparable(readRepo(reference, "app")!),
  );
}

for (const extension of ["js", "ts"]) {
  it(`upgrades cached side-effect imports and updates their semantics incrementally (${extension})`, async () => {
    await fixture(async (root, db, reference, dbPath) => {
      const entry = `entry.${extension}`;
      const setup = `setup.${extension}`;
      const filename = path.join(root, entry);

      fs.writeFileSync(filename, `import "./${setup}";`);
      fs.writeFileSync(path.join(root, setup), "export function run() {}");

      await save(
        root,
        db,
        dbPath,
      );

      const cached = readParsedFiles(db, "app").get(entry)!;

      for (const imported of cached.imports) delete imported.sideEffect;

      db.prepare("UPDATE file_parse SET payload = ? WHERE file = ?").run(
        encodeParsedFile(cached),
        entry,
      );

      db.exec(
        "UPDATE file_parse SET version = 7; UPDATE file_edge SET side_effect = NULL;",
      );

      const counts = { parse: 0, types: 0 };

      await save(
        root,
        db,
        dbPath,
        "app",
        counts,
      );

      assert.equal(counts.parse, 2);
      assert.equal(counts.types, 0);

      assert.equal(
        readParsedFiles(db, "app").get(entry)?.imports[0]?.sideEffect,
        true,
      );

      assert.equal(
        readFileSkeleton(db, "app")[entry]?.out[0]?.sideEffect,
        true,
      );

      await assertClean(
        root,
        db,
        reference,
      );

      fs.writeFileSync(filename, `import { run } from "./${setup}";`);

      await save(
        root,
        db,
        dbPath,
      );

      assert.equal(
        readFileSkeleton(db, "app")[entry]?.out[0]?.sideEffect,
        undefined,
      );

      await assertClean(
        root,
        db,
        reference,
      );
    });
  });
}

async function fixture(
  run: (
    root: string,
    db: IndexDb,
    reference: IndexDb,
    dbPath: string,
  ) => Promise<void>,
) {
  const host = fs.mkdtempSync(path.join(os.tmpdir(), "file-incremental-"));
  const root = path.join(host, "app");
  fs.mkdirSync(root);
  const dbPath = path.join(host, "index.sqlite");
  const db = openIndex(dbPath);
  const reference = openIndex(path.join(host, "reference.sqlite"));

  try {
    await run(
      root,
      db,
      reference,
      dbPath,
    );
  }

  finally {
    db.close();
    reference.close();
    fs.rmSync(host, { recursive: true, force: true });
  }
}

it("reparses the old syntax format once to recover exact call positions", async () => {
  await fixture(async (root, db, reference, dbPath) => {
    fs.writeFileSync(
      path.join(root, "a.js"),
      "export class A { foo() {} }\nexport class B { foo() {} }\nconst a = new A(); const b = new B();\na.foo(); b.foo();\n",
    );

    await save(
      root,
      db,
      dbPath,
    );

    const parsed = readParsedFiles(db, "app").get("a.js")!;

    for (const fact of parsed.facts) {
      delete fact.name_start;
      delete fact.name_end;
      delete fact.call_start;
      delete fact.call_end;
    }

    db.prepare("UPDATE file_parse SET version = 1, payload = ?").run(
      encodeParsedFile(parsed),
    );

    db.exec(
      "UPDATE fact_data SET name_start = NULL, name_end = NULL, call_start = NULL, call_end = NULL",
    );

    const counts = { parse: -1, types: 0 };

    await save(
      root,
      db,
      dbPath,
      "app",
      counts,
    );

    assert.equal(counts.parse, 1);

    const facts = readFactsMap(db, "app")["a.js"]!.facts;

    const calls = facts.filter(
      (fact) => fact.role === "call" && fact.name === "foo",
    );

    assert.deepEqual(
      calls.map((fact) => fact.origin?.symbol),
      ["a.js/A//foo/method", "a.js/B//foo/method"],
    );

    assert.ok(
      calls.every((fact) => fact.name_start != null && fact.call_end != null),
    );

    await assertClean(
      root,
      db,
      reference,
    );

    const quiet = await save(
      root,
      db,
      dbPath,
      "app",
      counts,
    );

    assert.equal(quiet.quiet, true);
    assert.equal(counts.parse, 0);
  });
});

for (const extension of ["js", "ts"]) {
  it(`rebuilds version 3 syntax to recover subscript calls and updates them incrementally (${extension})`, async () => {
    await fixture(async (root, db, reference, dbPath) => {
      const entry = `entry.${extension}`;
      const dependency = `store.${extension}`;

      const source = `import { Store } from "./${dependency}";
const obj = new Store();
export function run() { return obj['save'](); }`;

      fs.writeFileSync(path.join(root, entry), source);

      fs.writeFileSync(
        path.join(root, dependency),
        "export class Store { save() {} remove() {} }\n",
      );

      await save(
        root,
        db,
        dbPath,
      );

      const parsed = readParsedFiles(db, "app").get(entry)!;

      parsed.facts = parsed.facts.filter(
        (fact) => fact.role !== "call" || fact.name !== "save",
      );

      db.prepare(
        "UPDATE file_parse SET version = 3, payload = ? WHERE file = ?",
      ).run(encodeParsedFile(parsed), entry);

      db.prepare(
        "DELETE FROM fact_data WHERE file_id IN (SELECT id FROM fact_file WHERE file = ?) AND role = 'call' AND name = 'save'",
      ).run(entry);

      const counts = { parse: -1, types: 0 };

      const updated = await save(
        root,
        db,
        dbPath,
        "app",
        counts,
      );

      assert.equal(counts.parse, 1);
      assert.equal(updated.quiet, false);

      const calls = () =>
        readRepo(db, "app")!.factsMap[entry]!.facts.filter(
          (fact) => fact.role === "call" && fact.object === "obj",
        );

      assert.equal(calls().length, 1);
      assert.equal(calls()[0]!.name, "save");
      assert.equal(calls()[0]!.origin?.file, dependency);

      const quiet = await save(
        root,
        db,
        dbPath,
        "app",
        counts,
      );

      assert.equal(quiet.quiet, true);
      assert.equal(counts.parse, 0);

      fs.writeFileSync(
        path.join(root, entry),
        source.replace("'save'", "'remove'"),
      );

      await save(
        root,
        db,
        dbPath,
        "app",
        counts,
      );

      assert.equal(counts.parse, 1);
      assert.equal(calls().length, 1);
      assert.equal(calls()[0]!.name, "remove");
      assert.equal(calls()[0]!.origin?.file, dependency);

      await assertClean(
        root,
        db,
        reference,
      );
    });
  });

  it(`rebuilds version 2 import paths and shadowed targets, then updates incrementally (${extension})`, async () => {
    await fixture(async (root, db, reference, dbPath) => {
      const entry = `entry.${extension}`;
      const dependency = `dep.${extension}`;
      const decoy = `decoy.${extension}`;

      const source = `import { leaf } from "./${dependency}";
export function outer() { return leaf(); }
export function inner() { function leaf() { return "local"; } return leaf(); }
export function load() { return import(resolvePath("./${decoy}")); }
function resolvePath(name${extension === "ts" ? ": string" : ""}) { return name; }`;

      fs.writeFileSync(path.join(root, entry), source);

      fs.writeFileSync(
        path.join(root, dependency),
        "export function leaf() {}",
      );

      fs.writeFileSync(path.join(root, decoy), "export function leaf() {}");

      await save(
        root,
        db,
        dbPath,
      );

      const parsed = readParsedFiles(db, "app").get(entry)!;

      parsed.imports.push({
        source: `./${decoy}`,
        specifiers: ["*"],
        kind: "import",
        line: 4,
      });

      db.prepare("UPDATE file_parse SET payload = ? WHERE file = ?").run(
        encodeParsedFile(parsed),
        entry,
      );

      db.exec("UPDATE file_parse SET version = 2");

      const intern = db.prepare(
        "INSERT INTO fact_string(value) VALUES (?) ON CONFLICT(value) DO NOTHING",
      );

      intern.run(dependency);
      intern.run(`${dependency}///leaf/function`);

      db.prepare(
        `UPDATE fact_data
        SET origin_file_id = (SELECT id FROM fact_string WHERE value = ?),
            origin_symbol_id = (SELECT id FROM fact_string WHERE value = ?),
            origin_source = 'import', likely = 'imported'
        WHERE file_id IN (SELECT id FROM fact_file WHERE file = ?)
          AND role = 'call'
          AND in_function_id = (SELECT id FROM fact_string WHERE value = 'inner')`,
      ).run(
        dependency,
        `${dependency}///leaf/function`,
        entry,
      );

      const counts = { parse: -1, types: 0 };

      const updated = await save(
        root,
        db,
        dbPath,
        "app",
        counts,
      );

      assert.equal(counts.parse, 3);
      assert.equal(updated.quiet, false);
      assert.equal(readParsedFiles(db, "app").get(entry)!.imports.length, 1);

      const snapshot = readRepo(db, "app")!;

      assert.deepEqual(
        snapshot.fileMap[entry]!.out.map((edge) => edge.to),
        [dependency],
      );

      const maps = graphFromMaps(
        snapshot.fileMap,
        snapshot.factsMap,
        { root },
      );

      const reader = openIndexRead(dbPath);

      try {
        const sql = graphFromMaps(
          readFileSkeleton(reader, "app"),
          {},
          { root },
        );

        sql.sql = { db: reader, repo: "app" };

        const sqlIndex = indexFromMaps([sql], { root });

        sqlIndex.db = reader;

        for (const symbol of ["inner", "outer"]) {
          const query = {
            queries: [{ file: entry, symbol, direction: "outgoing" }],
          };

          const expected = await runCardTool(
            maps,
            "context",
            query,
          );

          const actual = await runCardTool(
            sqlIndex,
            "context",
            query,
          );

          assert.equal(actual, expected);

          if (symbol === "inner")
            assert.ok(!actual.includes(dependency), actual);

          else assert.ok(actual.includes(dependency), actual);
        }
      }

      finally {
        reader.close();
      }

      await assertClean(
        root,
        db,
        reference,
      );

      const quiet = await save(
        root,
        db,
        dbPath,
        "app",
        counts,
      );

      assert.equal(quiet.quiet, true);
      assert.equal(counts.parse, 0);

      fs.writeFileSync(
        path.join(root, entry),
        source
          .replace('function leaf() { return "local"; } ', "")
          .replace(`resolvePath("./${decoy}")`, `"./${decoy}"`),
      );

      await save(
        root,
        db,
        dbPath,
        "app",
        counts,
      );

      assert.equal(counts.parse, 1);

      const changed = readRepo(db, "app")!;

      assert.deepEqual(
        changed.fileMap[entry]!.out.map((edge) => edge.to).sort(),
        [dependency, decoy].sort(),
      );

      const innerCall = changed.factsMap[entry]!.facts.find(
        (fact) => fact.role === "call" && fact.inFunction === "inner",
      );

      assert.equal(innerCall?.origin?.file, dependency);
      assert.equal(innerCall?.origin?.symbol, `${dependency}///leaf/function`);

      await assertClean(
        root,
        db,
        reference,
      );
    });
  });
}

it("reuses syntax through an eight-file cone, keeps unrelated rows and matches a clean build", async () => {
  await fixture(async (root, db, reference, dbPath) => {
    fs.writeFileSync(
      path.join(root, "f0.js"),
      "export function f0() { return 1; }\n",
    );

    for (let n = 1; n < 8; n++) {
      fs.writeFileSync(
        path.join(root, `f${n}.js`),
        `import { f${n - 1} } from './f${n - 1}.js'; export function f${n}() { return f${n - 1}(); }\n`,
      );
    }

    fs.writeFileSync(
      path.join(root, "unrelated.js"),
      "export const stable = 1;\n",
    );

    await save(
      root,
      db,
      dbPath,
    );

    const before = db
      .prepare("SELECT * FROM fact WHERE file = 'unrelated.js'")
      .all();

    const cached = db
      .prepare("SELECT payload FROM file_parse WHERE file = 'f7.js'")
      .get();

    fs.writeFileSync(
      path.join(root, "f0.js"),
      "function renamed() { return 2; } export { renamed as f0 };\n",
    );

    const counts = { parse: -1, types: 0 };

    const work = await save(
      root,
      db,
      dbPath,
      "app",
      counts,
    );

    assert.equal(counts.parse, 1);

    assert.deepEqual(
      work.plan?.resolve,
      Array.from({ length: 7 }, (_, n) => `f${n + 1}.js`),
    );

    assert.deepEqual(
      db.prepare("SELECT * FROM fact WHERE file = 'unrelated.js'").all(),
      before,
    );

    assert.deepEqual(
      db.prepare("SELECT payload FROM file_parse WHERE file = 'f7.js'").get(),
      cached,
    );

    await assertClean(
      root,
      db,
      reference,
    );

    const quiet = await save(
      root,
      db,
      dbPath,
      "app",
      counts,
    );

    assert.equal(quiet.quiet, true);
    assert.equal(counts.parse, 0);

    for (const row of readParsedFiles(db, "app").values()) {
      assert(
        row.facts.every((fact) => !fact.origin && !fact.lib && !fact.likely),
      );
    }
  });
});

for (const extension of ["js", "ts"]) {
  it(`${extension}: an unrelated unresolved call stays outside the changed module's cone`, async () => {
    await fixture(async (root, db, reference, dbPath) => {
      const target = `target.${extension}`;
      const consumer = `consumer.${extension}`;
      const unrelated = `unrelated.${extension}`;

      fs.writeFileSync(
        path.join(root, target),
        "export function foo() { return {}; }\n",
      );

      fs.writeFileSync(
        path.join(root, consumer),
        `import { foo } from './${target}'; export const use = () => foo().bar();\n`,
      );

      fs.writeFileSync(
        path.join(root, unrelated),
        `export function unknown(value${extension === "ts" ? ": any" : ""}) { return value.missing(); }\n`,
      );

      await save(
        root,
        db,
        dbPath,
      );

      const rows = () =>
        db.prepare("SELECT * FROM fact WHERE file = ?").all(unrelated);

      const before = rows();

      const method = () =>
        readRepo(db, "app")!.factsMap[consumer]!.facts.find(
          (fact) => fact.role === "call" && fact.name === "bar",
        );

      assert.equal(method()?.origin, undefined);

      fs.writeFileSync(
        path.join(root, target),
        "export function foo() { return { bar() { return 1; } }; }\n",
      );

      const work = await save(
        root,
        db,
        dbPath,
      );

      assert.deepEqual(work.plan?.resolve, [consumer]);
      assert.equal(method()?.origin?.file, target);
      assert.deepEqual(rows(), before);

      await assertClean(
        root,
        db,
        reference,
      );
    });
  });
}

it("restores raw override candidates when an unchanged subclass loses its base method", async () => {
  await fixture(async (root, db, reference, dbPath) => {
    fs.writeFileSync(
      path.join(root, "base.ts"),
      "export class Base { m() { return 1; } }\n",
    );

    fs.writeFileSync(
      path.join(root, "child.ts"),
      "import { Base } from './base'; export class Child extends Base { m() { return 2; } }\n",
    );

    await save(
      root,
      db,
      dbPath,
    );

    const method = () =>
      readRepo(db, "app")!.factsMap["child.ts"]!.facts.find(
        (fact) => fact.declKind === "method",
      );

    assert.match(method()!.overrides!, /Base\/.*m\/method/);

    fs.writeFileSync(
      path.join(root, "base.ts"),
      "export class Base { n() { return 1; } }\n",
    );

    const counts = { parse: -1, types: 0 };

    await save(
      root,
      db,
      dbPath,
      "app",
      counts,
    );

    assert.equal(counts.parse, 1);
    assert.equal(method()!.overrides, undefined);

    await assertClean(
      root,
      db,
      reference,
    );
  });
});

it("unions simultaneous changes through cycles and aliased barrels, including shifted export lines", async () => {
  await fixture(async (root, db, reference, dbPath) => {
    const sources = {
      "a.js":
        "import { b } from './b.js'; export function a() { return b(); }\n",
      "b.js":
        "import { a } from './a.js'; export function b() { return a(); }\n",
      "barrel.js": "export { a as entry } from './a.js';\n",
      "consumer.js":
        "import { entry as alias } from './barrel.js'; export const run = () => alias();\n",
      "x.js": "export function x() { return 1; }\n",
      "y.js": "import { x } from './x.js'; export const result = () => x();\n",
    };

    for (const [id, code] of Object.entries(sources)) {
      fs.writeFileSync(path.join(root, id), code);
    }

    await save(
      root,
      db,
      dbPath,
    );

    fs.writeFileSync(
      path.join(root, "a.js"),
      `// moved declaration\n${sources["a.js"].replace("return b();", "return b() + 1;")}`,
    );

    fs.writeFileSync(
      path.join(root, "x.js"),
      sources["x.js"].replace("1", "2"),
    );

    const counts = { parse: -1, types: 0 };

    const work = await save(
      root,
      db,
      dbPath,
      "app",
      counts,
    );

    assert.equal(counts.parse, 2);

    assert.deepEqual(work.plan?.resolve, [
      "b.js",
      "barrel.js",
      "consumer.js",
      "y.js",
    ]);

    assert.equal(
      readRepo(db, "app")!.fileMap["barrel.js"]!.exports.entry!.line,
      2,
    );

    await assertClean(
      root,
      db,
      reference,
    );
  });
});

it("configuration changes resolve cached syntax and newly preferred paths refresh old imports", async () => {
  await fixture(async (root, db, reference, dbPath) => {
    fs.writeFileSync(
      path.join(root, "one.ts"),
      "export function value() { return 1; }\n",
    );

    fs.writeFileSync(
      path.join(root, "two.ts"),
      "export function value() { return 2; }\n",
    );

    fs.writeFileSync(
      path.join(root, "consumer.ts"),
      "import { value } from '@value'; export const use = () => value();\n",
    );

    const config = (file: string) =>
      fs.writeFileSync(
        path.join(root, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: { paths: { "@value": [`./${file}`] } },
        }),
      );

    config("one.ts");

    await save(
      root,
      db,
      dbPath,
    );

    config("two.ts");
    const counts = { parse: -1, types: 0 };

    await save(
      root,
      db,
      dbPath,
      "app",
      counts,
    );

    assert.equal(counts.parse, 0);

    assert.equal(
      readRepo(db, "app")!.fileMap["consumer.ts"]!.out[0]!.to,
      "two.ts",
    );

    await assertClean(
      root,
      db,
      reference,
    );

    config("preferred");

    fs.writeFileSync(
      path.join(root, "preferred.ts"),
      "export function value() { return 3; }\n",
    );

    await save(
      root,
      db,
      dbPath,
    );

    fs.writeFileSync(
      path.join(root, "preferred.js"),
      "export function value() { return 4; }\n",
    );

    await save(
      root,
      db,
      dbPath,
      "app",
      counts,
    );

    assert.equal(counts.parse, 1);

    assert.equal(
      readRepo(db, "app")!.fileMap["consumer.ts"]!.out[0]!.to,
      "preferred.js",
    );

    await assertClean(
      root,
      db,
      reference,
    );
  });
});

it("global additions and removals refresh files without import edges using cached syntax", async () => {
  await fixture(async (root, db, reference, dbPath) => {
    fs.writeFileSync(
      path.join(root, "global.ts"),
      "export {}; declare global { function shared(): number; }\n",
    );

    fs.writeFileSync(
      path.join(root, "use.ts"),
      "export const use = () => shared();\n",
    );

    await save(
      root,
      db,
      dbPath,
    );

    for (const declaration of [
      "export {}; declare global { function other(): string; }\n",
      "export {};\n",
    ]) {
      fs.writeFileSync(path.join(root, "global.ts"), declaration);
      const counts = { parse: -1, types: 0 };

      const work = await save(
        root,
        db,
        dbPath,
        "app",
        counts,
      );

      assert.equal(counts.parse, 1);
      assert(work.plan?.resolve?.includes("use.ts"));

      await assertClean(
        root,
        db,
        reference,
      );
    }
  });
});

it("a missing syntax cache is rebuilt once, then quiet runs skip parsing and TS", async () => {
  await fixture(async (root, db, reference, dbPath) => {
    fs.writeFileSync(path.join(root, "entry.js"), "export const value = 1;\n");

    await save(
      root,
      db,
      dbPath,
    );

    db.exec("DELETE FROM file_parse");
    const counts = { parse: -1, types: 0 };

    await save(
      root,
      db,
      dbPath,
      "app",
      counts,
    );

    assert.equal(counts.parse, 1);
    assert.equal(readParsedFiles(db, "app").size, 1);

    await assertClean(
      root,
      db,
      reference,
    );

    counts.types = 0;

    await save(
      root,
      db,
      dbPath,
      "app",
      counts,
    );

    assert.equal(counts.parse, 0);
    assert.equal(counts.types, 0);
  });
});

it("parent and in-process paths propagate changes across three repos without parsing consumers", async () => {
  for (const mode of ["parent", "in-process"]) {
    await fixture(async (root, db, reference, dbPath) => {
      const roots = ["lib", "middle", "web", "independent"].map((name) => {
        const directory = path.join(root, name);
        fs.mkdirSync(directory);

        return { name, path: directory };
      });

      const put = (repo: number, code: string) =>
        fs.writeFileSync(path.join(roots[repo]!.path, "index.ts"), code);

      put(0, "export function foo() { return 1; }\n");

      put(
        1,
        "import { foo } from 'lib/index'; export const use = () => foo();\n",
      );

      put(
        2,
        "import { use } from 'middle/index'; export const run = () => use();\n",
      );

      put(3, "export const stable = 1;\n");

      const write = async () => {
        if (mode === "parent") {
          // structuredClone also exercises loss of WeakMap associations at an IPC boundary.
          const works = await Promise.all(
            roots.map(async (item) =>
              structuredClone(await buildSnapshotWork({ ...item, dbPath })),
            ),
          );

          stampCrossRepoOnWorks(
            works,
            roots.map((item) => createJavascriptPack(item.path)),
            undefined,
            db,
          );

          for (const work of works) {
            await persistRoot(
              db,
              work.name,
              work.path,
              work.fileMap,
              null,
              { path: work.path },
              undefined,
              work.factsMap,
              {
                quiet: work.quiet,
                plan: work.plan ?? undefined,
                git: work.git,
                syntax: work.syntax,
              },
            );
          }

          return works;
        }

        const index = buildRepoIndex(
          roots,
          createJavascriptPack,
          undefined,
          { dbPath },
        );

        const seedFacts = Object.fromEntries(
          roots.map((item) => [item.name, readFactsMap(db, item.name)]),
        );

        const facts = buildFactsMaps(index.snapshots, { seedFacts });

        for (const snap of index.snapshots) {
          await persistRoot(
            db,
            snap.name,
            snap.path,
            snap.fileMap,
            null,
            { path: snap.path },
            undefined,
            facts[snap.name],
            {
              quiet: index.quiet[snap.name],
              plan: index.plans[snap.name] ?? undefined,
            },
          );
        }

        return index.snapshots.map((snap) => ({
          ...snap,
          plan: index.plans[snap.name],
          quiet: index.quiet[snap.name],
        }));
      };

      await write();

      const unaffected = db
        .prepare("SELECT * FROM fact WHERE repo = 'independent'")
        .all();

      put(0, "function renamed() { return 2; } export { renamed as foo };\n");
      const changed = await write();

      assert(
        changed
          .find((work) => work.name === "middle")
          ?.plan?.resolve?.includes("index.ts"),
        mode,
      );

      assert(
        changed
          .find((work) => work.name === "web")
          ?.plan?.resolve?.includes("index.ts"),
        mode,
      );

      assert.equal(
        changed.find((work) => work.name === "independent")?.quiet,
        true,
        mode,
      );

      assert.deepEqual(
        db.prepare("SELECT * FROM fact WHERE repo = 'independent'").all(),
        unaffected,
      );

      const clean = buildRepoIndex(roots, createJavascriptPack);
      const facts = buildFactsMaps(clean.snapshots);

      for (const snap of clean.snapshots) {
        await persistRoot(
          reference,
          snap.name,
          snap.path,
          snap.fileMap,
          null,
          { path: snap.path },
          undefined,
          facts[snap.name],
          { rebuild: true },
        );

        assert.deepEqual(
          comparable(readRepo(db, snap.name)!),
          comparable(readRepo(reference, snap.name)!),
          `${mode}/${snap.name}`,
        );
      }
    });
  }
});
