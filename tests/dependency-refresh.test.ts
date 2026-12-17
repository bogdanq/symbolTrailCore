/** Повторная сборка должна видеть изменения целей в неизменённом потребителе. */
import { it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { buildFileGraph } from "../src/code-index/file-graph";
import { buildRepoIndex } from "../src/code-index/file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import {
  buildFactsMap,
  buildFactsMaps,
} from "../src/code-index/fact-graph/index.ts";
import { buildSnapshotWork, preparsedOf } from "../src/code-index/run/snapshot";
import { persistRoot } from "../src/code-index/run/pipeline/index.ts";
import {
  openIndex,
  readFactsMap,
  readRepo,
  type IndexDb,
} from "../src/sqlite/store.ts";

const target =
  "export function foo() { return 1; }\nexport class C { m() { return 2; } }\n";

// Снимок, несколько корней и самостоятельный persist используют разные входы run.
async function write(
  root: string,
  db: IndexDb,
  mode: string,
  dbPath = path.join(root, "index.sqlite"),
): Promise<void> {
  if (mode === "snapshot") {
    const work = await buildSnapshotWork({ path: root, name: "app", dbPath });

    await persistRoot(
      db,
      "app",
      root,
      work.fileMap,
      null,
      { path: root },
      undefined,
      work.factsMap,
      {
        git: work.git,
        quiet: work.quiet,
        plan: work.plan ?? undefined,
      },
    );

    return;
  }

  if (mode === "repo-index") {
    const index = buildRepoIndex(
      [{ path: root, name: "app" }],
      createJavascriptPack,
      undefined,
      { dbPath },
    );

    const snapshot = index.snapshots[0]!;
    const ready = preparsedOf(index.parsed.app!);

    const facts = buildFactsMaps(index.snapshots, {
      preparsed: { app: ready },
      seedFacts: {
        app: readFactsMap(
          db,
          "app",
          { skipFiles: [...ready.keys()] },
        ),
      },
    });

    await persistRoot(
      db,
      "app",
      root,
      snapshot.fileMap,
      null,
      { path: root },
      undefined,
      facts.app,
      {
        quiet: index.quiet.app,
        plan: index.plans.app ?? undefined,
      },
    );

    return;
  }

  const graph = buildFileGraph(root, createJavascriptPack(root));

  await persistRoot(
    db,
    "app",
    root,
    graph.fileMap,
    null,
    { path: root },
  );
}

function stableRows(db: IndexDb, file: string): unknown {
  return {
    facts: db
      .prepare("SELECT id FROM fact WHERE file = ? ORDER BY id")
      .all(file),
    chunks: db
      .prepare("SELECT * FROM chunk WHERE file = ? ORDER BY id")
      .all(file),
    blame: db
      .prepare("SELECT * FROM blame WHERE file = ? ORDER BY start")
      .all(file),
  };
}

// SQLite не хранит пустые группы файлов без фактов, в отличие от билдеров.
function nonempty(facts: ReturnType<typeof buildFactsMap>) {
  return Object.fromEntries(
    Object.entries(facts).filter(([, group]) => group.facts.length),
  );
}

for (const extension of ["js", "ts"]) {
  for (const mode of ["snapshot", "repo-index", "persist"]) {
    for (const change of ["alias", "delete", "rename"]) {
      it(`${mode}/${extension}: ${change} of a target refreshes callers through an unchanged barrel`, async () => {
        const root = fs.mkdtempSync(
          path.join(os.tmpdir(), "dependency-refresh-"),
        );

        const db = openIndex(path.join(root, "index.sqlite"));

        try {
          fs.writeFileSync(path.join(root, `b.${extension}`), target);

          fs.writeFileSync(
            path.join(root, `entry.${extension}`),
            `export { foo, C } from "./b.${extension}";\n`,
          );

          fs.writeFileSync(
            path.join(root, `a.${extension}`),
            `import { foo, C } from "./entry.${extension}";
export function run() { return foo() + new C().m(); }
export function unknown(obj${extension === "ts" ? ": { m(): number }" : ""}) { return obj.m(); }
export const result = foo();
`,
          );

          fs.writeFileSync(
            path.join(root, `unrelated.${extension}`),
            target.replace("1", "10"),
          );

          await write(
            root,
            db,
            mode,
          );

          const before = stableRows(db, `a.${extension}`);
          const unrelated = stableRows(db, `unrelated.${extension}`);

          const { factsMap } = readRepo(db, "app")!;
          const initial = factsMap[`a.${extension}`]!.facts;

          assert.equal(
            initial
              .find((fact) => fact.role === "call" && fact.name === "foo")
              ?.origin?.symbol?.includes("foo"),
            true,
          );

          assert.equal(
            initial.find((fact) => fact.name === "result")?.initializedBy,
            `b.${extension}///foo/function`,
          );

          if (change === "alias") {
            fs.writeFileSync(
              path.join(root, `b.${extension}`),
              target.replace("function foo", "function renamed") +
                "export { renamed as foo };\n",
            );
          }

          else if (change === "delete") {
            fs.unlinkSync(path.join(root, `b.${extension}`));
          }

          else {
            fs.renameSync(
              path.join(root, `b.${extension}`),
              path.join(root, `renamed.${extension}`),
            );
          }

          await write(
            root,
            db,
            mode,
          );

          const graph = buildFileGraph(root, createJavascriptPack(root));
          const full = buildFactsMap(graph.fileMap);
          const incremental = readRepo(db, "app")!;
          const updated = incremental.factsMap[`a.${extension}`]!.facts;

          assert.equal(
            updated.find((fact) => fact.name === "result")?.initializedBy,
            change === "alias"
              ? `b.${extension}///renamed/function`
              : undefined,
          );

          // Сравниваем все факты: включая методы, unresolved и отказ от одноимённого соседа.
          assert.deepEqual(nonempty(incremental.factsMap), nonempty(full));

          assert.deepEqual(
            incremental.fileMap[`entry.${extension}`]?.exports,
            graph.fileMap[`entry.${extension}`]?.exports,
          );

          assert.deepEqual(stableRows(db, `a.${extension}`), before);
          assert.deepEqual(stableRows(db, `unrelated.${extension}`), unrelated);

          const unchanged = stableRows(db, `a.${extension}`);

          await write(
            root,
            db,
            mode,
          );

          assert.deepEqual(stableRows(db, `a.${extension}`), unchanged);
        }

        finally {
          db.close();
          fs.rmSync(root, { recursive: true, force: true });
        }
      });
    }
  }
}

for (const extension of ["js", "ts"]) {
  it(`repo-index/${extension}: changing a returned contract refreshes an unchanged method consumer`, async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "returned-method-refresh-"),
    );

    const db = openIndex(path.join(root, "index.sqlite"));

    const factory =
      "export function foo() { const bar = () => {}; return { bar }; }\n";

    const annotated =
      extension === "ts"
        ? factory.replace("foo()", "foo(): { bar: () => void }")
        : "/** @returns {{ bar: () => void }} */\n" + factory;

    try {
      fs.writeFileSync(path.join(root, `b.${extension}`), factory);

      fs.writeFileSync(
        path.join(root, `a.${extension}`),
        `import { foo } from "./b.${extension}";\nconst value = foo();\nvalue.bar();\n`,
      );

      await write(
        root,
        db,
        "repo-index",
      );

      const before = stableRows(db, `a.${extension}`);

      for (const [source, resolved] of [
        [annotated, false],
        [factory, true],
      ] as const) {
        fs.writeFileSync(path.join(root, `b.${extension}`), source);

        await write(
          root,
          db,
          "repo-index",
        );

        const incremental = readRepo(db, "app")!;
        const graph = buildFileGraph(root, createJavascriptPack(root));
        const full = buildFactsMap(graph.fileMap);

        const call = incremental.factsMap[`a.${extension}`]!.facts.find(
          (fact) => fact.role === "call" && fact.name === "bar",
        );

        assert.ok(call);
        assert.deepEqual(nonempty(incremental.factsMap), nonempty(full));
        assert.deepEqual(stableRows(db, `a.${extension}`), before);

        if (!resolved && extension === "js") {
          assert.equal(call.origin, undefined);
          assert.equal(call.originResolution, undefined);

          continue;
        }

        const declaration = incremental.factsMap[`b.${extension}`]!.facts.find(
          (fact) =>
            fact.role === "decl" &&
            fact.name === "bar" &&
            (resolved
              ? fact.declKind === "function"
              : fact.declKind === "variable" &&
                fact.span_start === source.indexOf("bar: () => void")),
        );

        assert.ok(declaration);

        assert.deepEqual(call.origin, {
          file: `b.${extension}`,
          symbol: declaration.symbol,
        });

        assert.deepEqual(call.originResolution, {
          source: "typescript",
          target: resolved ? "declaration" : "contract",
        });
      }
    }

    finally {
      db.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

it("a running MCP server sees refreshed origins after successive publications", async () => {
  const host = fs.mkdtempSync(path.join(os.tmpdir(), "dependency-mcp-"));
  const root = path.join(host, "app");
  const dbPath = path.join(host, ".SymbolTrail/db/app/index.sqlite");
  const client = new Client({ name: "dependency-refresh", version: "1" });
  const db = openIndex(dbPath);

  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name, value]) => !name.startsWith("FILEGRAPH_") && value !== undefined,
    ),
  ) as Record<string, string>;

  try {
    fs.cpSync(
      path.resolve("src"),
      path.join(host, "src"),
      {
        recursive: true,
        filter: (source) => !/\.(test|spec)\.[cm]?[jt]sx?$/.test(source),
      },
    );

    fs.symlinkSync(
      path.resolve("node_modules"),
      path.join(host, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    );

    fs.writeFileSync(path.join(host, "package.json"), '{"type":"module"}');
    fs.mkdirSync(root);

    fs.writeFileSync(
      path.join(host, ".SymbolTrail/index-roots.json"),
      JSON.stringify({
        active: "app",
        db: [{ root: "app", roots: [{ name: "app", path: root }] }],
      }),
    );

    fs.writeFileSync(path.join(root, "b.js"), target);

    fs.writeFileSync(
      path.join(root, "entry.js"),
      'export { foo } from "./b.js";\n',
    );

    fs.writeFileSync(
      path.join(root, "a.js"),
      'import { foo } from "./entry.js";\nexport function run() { return foo(); }\n',
    );

    await write(
      root,
      db,
      "snapshot",
      dbPath,
    );

    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [
          "--import",
          path.resolve("node_modules/tsx/dist/loader.mjs"),
          path.join(host, "src/mcp-graph/index.ts"),
        ],
        cwd: host,
        env,
        stderr: "pipe",
      }),
    );

    const initial = await client.callTool({
      name: "context",
      arguments: {
        queries: [
          { repo: "app", file: "b.js", symbol: "foo", direction: "incoming" },
        ],
      },
    });

    assert.match(JSON.stringify(initial.content), /fanIn=1\b/);

    fs.writeFileSync(
      path.join(root, "b.js"),
      target.replace("function foo", "function renamed") +
        "export { renamed as foo };\n",
    );

    await write(
      root,
      db,
      "snapshot",
      dbPath,
    );

    const renamed = await client.callTool({
      name: "context",
      arguments: {
        queries: [
          {
            repo: "app",
            file: "b.js",
            symbol: "renamed",
            direction: "incoming",
          },
        ],
      },
    });

    assert.match(JSON.stringify(renamed.content), /fanIn=1\b/);
    assert.match(JSON.stringify(renamed.content), /a.js/);
    fs.unlinkSync(path.join(root, "b.js"));

    await write(
      root,
      db,
      "snapshot",
      dbPath,
    );

    const removed = await client.callTool({
      name: "context",
      arguments: {
        queries: [
          { repo: "app", file: "a.js", symbol: "run", direction: "outgoing" },
        ],
      },
    });

    assert.equal(Boolean(removed.isError), false);
    assert.ok(Array.isArray(removed.content));

    const indexedLines = removed.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("\n")
      .split("\n")
      .filter((line) => !/^\d+  /.test(line))
      .join("\n");

    // Строка реэкспорта может остаться в source, но индексных целей b.js быть не должно.
    assert.doesNotMatch(indexedLines, /b\.js/);

    const published = readRepo(db, "app");

    assert.ok(published);
    assert.equal(published.fileMap["b.js"], undefined);

    for (const body of Object.values(published.factsMap)) {
      for (const fact of body.facts) {
        assert.notEqual(fact.origin?.file, "b.js");
      }
    }
  }

  finally {
    await client.close();
    db.close();
    fs.rmSync(host, { recursive: true, force: true });
  }
});
