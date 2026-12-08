import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../../../code-index/file-graph/index.ts";
import { buildRepoIndex } from "../../../code-index/file-graph/repo/index.ts";
import {
  buildFactsMap,
  buildFactsMaps,
} from "../../../code-index/fact-graph/index.ts";
import type { Fact } from "../../../code-index/fact-graph/index.ts";
import { createJavascriptPack } from "../../../code-index/lang/index.ts";
import {
  openIndex,
  readFactsMap,
  readFileSkeleton,
  removeUnselectedRepos,
  writeRepo,
  type RepoMaps,
} from "../../../sqlite/store.ts";
import { collectDelivery as runCardTool } from "../../context-delivery-fixture.ts";
import { asIndex, graphFromMaps, indexFromMaps } from "../../load.ts";
import { withQueryRead } from "../../store";
import { collectUnusedCatalog } from "../sites/unused/model";
import type { QuerySource } from "../../types.ts";
import { graphQuery } from "../graph/index.ts";
import { withFiles } from "./fixture.ts";
import { setCardLimits } from "./shared/limits.ts";

function unusedForFile(src: QuerySource, fileId: string) {
  const files = asIndex(src)
    .graphs.filter((graph) => graph.fileMap[fileId])
    .map((graph) => ({ id: fileId, graph }));

  assert.ok(files.length > 0);

  return withQueryRead(() => collectUnusedCatalog(src, files));
}

async function withIndexedSources(
  sources: Record<string, string>,
  run: (sources: QuerySource[], facts: Fact[], root: string) => Promise<void>,
): Promise<void> {
  await withFiles(sources, async (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap);

    const maps: RepoMaps = {
      fileMap,
      factsMap,
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    const file = path.join(root, "index.sqlite");
    const writer = openIndex(file);

    try {
      writeRepo(
        writer,
        "app",
        maps,
        { root, at: "t" },
      );
    }

    finally {
      writer.close();
    }

    const db = openIndex(file);

    try {
      assert.deepEqual(readFactsMap(db, "app"), factsMap);

      const graph = graphFromMaps(
        readFileSkeleton(db, "app"),
        {},
        { root },
      );

      graph.sql = { db, repo: "app" };
      const sql = indexFromMaps([graph], { root });
      sql.db = db;

      await run(
        [
          graphFromMaps(
            fileMap,
            factsMap,
            { root },
          ),
          sql,
        ],
        Object.values(factsMap).flatMap((group) => group.facts),
        root,
      );

      // Повторное разрешение обновляет привязки, сохраняя идентичность мест вызова.
      const identities = db.prepare("SELECT id FROM fact ORDER BY id").all();

      db.exec(
        "UPDATE fact_data SET binding_file_id = NULL, binding_symbol_id = NULL, binding_repo = NULL",
      );

      writeRepo(
        db,
        "app",
        maps,
        { root, at: "t2" },
        {
          files: [],
          resolve: Object.keys(fileMap),
          edges: [],
          exports: [],
          blame: [],
        },
      );

      assert.deepEqual(readFactsMap(db, "app"), factsMap);

      assert.deepEqual(
        db.prepare("SELECT id FROM fact ORDER BY id").all(),
        identities,
      );

      const restored = buildFactsMap(fileMap, {
        extractOnly: new Set(),
        seedFacts: factsMap,
      });

      assert.deepEqual(restored, factsMap);

      for (const [id, group] of Object.entries(restored)) {
        for (let index = 0; index < group.facts.length; index++) {
          if (group.facts[index]!.binding) {
            assert.notEqual(
              group.facts[index]!.binding,
              factsMap[id]!.facts[index]!.binding,
            );
          }
        }
      }
    }

    finally {
      db.close();
    }
  });
}

for (const extension of ["js", "ts"]) {
  it(`keeps the original call binding and deduplicates alias occurrences in maps and SQLite (${extension})`, async () => {
    const file = `entry.${extension}`;

    await withIndexedSources(
      {
        [file]:
          "export function work() {}\nconst a = work;\na(); a();\nwork();\n",
      },
      async (sources, facts) => {
        const binding = facts.find(
          (fact) => fact.role === "decl" && fact.name === "a",
        )!;

        const work = facts.find(
          (fact) => fact.role === "decl" && fact.name === "work",
        )!;

        const calls = facts.filter(
          (fact) => fact.role === "call" && fact.name === "a",
        );

        assert.equal(calls.length, 2);

        for (const call of calls) {
          assert.deepEqual(call.binding, { file, symbol: binding.symbol });
          assert.deepEqual(call.origin, { file, symbol: work.symbol });
        }

        const results = [];

        for (const src of sources) {
          const aliases = graphQuery(src, { file, symbol: "a" }).sites;

          const targets = graphQuery(src, {
            file,
            symbol: "work",
          }).sites.filter((site) => site.role === "call");

          assert.equal(aliases.length, 2);
          assert.equal(new Set(aliases.map((site) => site.call_start)).size, 2);
          assert.equal(targets.length, 3);

          const aliasCard = await runCardTool(
            src,
            "context",
            {
              queries: [{ file, symbol: "a", direction: "incoming" }],
            },
          );

          const workCard = await runCardTool(
            src,
            "context",
            {
              queries: [{ file, symbol: "work", direction: "incoming" }],
            },
          );

          assert.match(aliasCard, /^incoming 2 files=1$/m);
          assert.match(aliasCard, /^ +[\d:]+ [\d:]+ call a\b/m);
          assert.ok(workCard.includes(`binding a ${file}:2:7`), workCard);
          assert.match(workCard, /^incoming [3-9]\d* files=1$/m);

          const usage = graphQuery(src, {
            file,
            symbol: "a",
          });

          const catalog = await runCardTool(
            src,
            "dead",
            { queries: [{ src: file }] },
          );

          assert.ok(usage.count > 0);

          assert.ok(
            !unusedForFile(src, file).hits.some((hit) => hit.name === "a"),
          );

          results.push({
            aliases,
            targets,
            aliasCard,
            workCard,
            usage,
            catalog,
          });
        }

        assert.deepEqual(results[0], results[1]);
      },
    );
  });

  it(`keeps the selected binding and exact call site when the indexed parent body cannot be verified (${extension})`, async () => {
    const target = `target.${extension}`;
    const consumer = `consumer.${extension}`;

    const code = `import { work } from "./target";
const a = work;
const b = work;
export function run() {
  a(); a();
  b();
}
`;

    await withIndexedSources(
      {
        [target]: "export function work() { return 1; }\n",
        [consumer]: code,
      },
      async (sources, _facts, root) => {
        execFileSync(
          "git",
          ["init"],
          { cwd: root, stdio: "ignore" },
        );

        execFileSync(
          "git",
          ["add", target, consumer],
          { cwd: root, stdio: "ignore" },
        );

        execFileSync(
          "git",
          [
            "-c",
            "user.name=test",
            "-c",
            "user.email=test@example.invalid",
            "commit",
            "-m",
            "fixture",
          ],
          { cwd: root, stdio: "ignore" },
        );

        fs.writeFileSync(
          path.join(root, target),
          "export function work() { return 2; }\n",
        );

        fs.writeFileSync(
          path.join(root, consumer),
          code.replace("function run", "function raw"),
        );

        for (const src of sources) {
          const review = await runCardTool(
            src,
            "review",
            {
              queries: [{ files: [target] }],
            },
          );

          const bindingRows = review
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.startsWith("binding "));

          assert.deepEqual(bindingRows, [
            `binding a ${consumer}:2:7`,
            `binding b ${consumer}:3:7`,
          ]);

          setCardLimits(src, {
            CONTEXT_OUTGOING_LIST: 1,
            CONTEXT_INCOMING_LIST: 4,
          });

          const outgoing = await runCardTool(
            src,
            "context",
            {
              queries: [
                { file: consumer, symbol: "run", direction: "outgoing" },
              ],
            },
          );

          const incoming = await runCardTool(
            src,
            "context",
            {
              queries: [
                { file: target, symbol: "work", direction: "incoming" },
              ],
            },
          );

          assert.ok(outgoing.includes(`binding a ${consumer}:2:7`), outgoing);

          assert.ok(!outgoing.includes(`binding b ${consumer}:3:7`), outgoing);

          assert.doesNotMatch(outgoing, /^\[SOURCE\]/m);
          assert.match(outgoing, /consumer\.[jt]s:5:3 call a\b/);
          assert.doesNotMatch(outgoing, /function raw/);
          assert.match(incoming, /^incoming \d+ files=\d+$/m);

          const all = await runCardTool(
            src,
            "context",
            {
              queries: [
                {
                  file: consumer,
                  symbol: "run",
                  direction: "outgoing",
                  more: "all",
                },
              ],
            },
          );

          assert.ok(all.includes(`binding a ${consumer}:2:7`), all);
          assert.ok(all.includes(`binding b ${consumer}:3:7`), all);
        }
      },
    );
  });

  it(`keeps both target and binding addresses alongside the selected source (${extension})`, async () => {
    const file = `entry.${extension}`;

    await withIndexedSources(
      {
        [file]:
          "function work() {}\nconst a = work;\nexport function run() { a(); }\n",
      },
      async (sources) => {
        for (const src of sources) {
          const card = await runCardTool(
            src,
            "context",
            {
              queries: [{ file, symbol: "run", direction: "both" }],
            },
          );

          assert.ok(card.includes(`→ work ${file}:1:`), card);
          assert.ok(card.includes(`· binding a ${file}:2:`), card);
          assert.match(card, /3 export function run\(\) \{ a\(\); \}/);
        }
      },
    );
  });

  it(`binds calls to exact shadowed declarations, including blocks on one line (${extension})`, async () => {
    const file = `entry.${extension}`;

    const source = `function work() {}
function other() {}
const a = work;
function run() {
  const a = other;
  a();
}
a();
{ const a = work; a(); } { const a = other; a(); }
`;

    await withIndexedSources({ [file]: source }, async (sources, facts) => {
      const bindings = facts.filter(
        (fact) => fact.role === "decl" && fact.name === "a",
      );

      const calls = facts.filter(
        (fact) => fact.role === "call" && fact.name === "a",
      );

      assert.equal(bindings.length, 4);

      assert.deepEqual(
        calls.map((call) => call.binding?.symbol),
        [
          bindings[1]!.symbol,
          bindings[0]!.symbol,
          bindings[2]!.symbol,
          bindings[3]!.symbol,
        ],
      );

      for (const src of sources) {
        for (let index = 0; index < bindings.length; index++) {
          const binding = bindings[index]!;

          const lineStart =
            source.lastIndexOf("\n", binding.span_start! - 1) + 1;

          const column = binding.span_start! - lineStart + 1;

          const sites = graphQuery(src, {
            file,
            symbol: "a",
            line: binding.line,
            column,
          }).sites.filter((site) => site.role === "call");

          assert.equal(sites.length, 1);
          assert.equal(sites[0]!.binding?.symbol, binding.symbol);
        }
      }
    });
  });

  it(`records callable parameters, uninitialized and destructured variables without treating results as callees (${extension})`, async () => {
    const file = `entry.${extension}`;

    await withIndexedSources(
      {
        [file]: `function work() {}
function apply(callback${extension === "ts" ? ": () => void" : ""}) { callback(); }
let a;
a = work;
a();
function make() { return work; }
const result = make();
result();
const { execute } = { execute: work };
execute();
`,
      },
      async (sources, facts) => {
        for (const name of ["callback", "a", "result", "execute"]) {
          const decl = facts.find(
            (fact) => fact.role === "decl" && fact.name === name,
          )!;

          const call = facts.find(
            (fact) => fact.role === "call" && fact.name === name,
          )!;

          assert.deepEqual(call.binding, { file, symbol: decl.symbol });

          for (const src of sources) {
            const calls = graphQuery(src, { file, symbol: name }).sites.filter(
              (site) => site.role === "call",
            );

            assert.equal(calls.length, 1);
            assert.deepEqual(calls[0]!.binding, call.binding);
          }
        }

        assert.equal(
          facts.find((fact) => fact.role === "call" && fact.name === "make")!
            .binding,
          undefined,
        );

        assert.ok(
          facts
            .filter((fact) => fact.role !== "call")
            .every((fact) => fact.binding === undefined),
        );
      },
    );
  });

  it(`keeps imported variable bindings separate across repositories (${extension})`, async () => {
    await withFiles(
      {
        [`lib/index.${extension}`]:
          "export function work() {}\nexport const a = work;\n",
        [`app/index.${extension}`]:
          'import { a, work } from "lib";\na();\nconst wrapped = useUnit(work);\nwrapped();\n',
        [`other/index.${extension}`]:
          'import { work as importedWork } from "lib";\nfunction work() {}\nconst a = work;\na();\nconst wrapped = useUnit(importedWork);\nwrapped();\n',
      },
      async (root) => {
        const index = buildRepoIndex(
          ["lib", "app", "other"].map((name) => ({
            name,
            path: path.join(root, name),
          })),
          createJavascriptPack,
        );

        const maps = buildFactsMaps(index.snapshots);
        const db = openIndex(path.join(root, "index.sqlite"));

        try {
          const memory = [];
          const stored = [];

          for (const snapshot of index.snapshots) {
            const factsMap = maps[snapshot.name]!;

            writeRepo(
              db,
              snapshot.name,
              {
                fileMap: snapshot.fileMap,
                factsMap,
                gitMap: {
                  commits: {},
                  blame: {},
                  decl_lines: {},
                  sha_points: {},
                },
                issueMap: { issues: {}, commit_issue: {} },
                chunkMap: { chunks: [] },
              },
              { root: snapshot.path, at: "t" },
            );

            memory.push(
              graphFromMaps(
                snapshot.fileMap,
                factsMap,
                { root: snapshot.path },
                { repo: snapshot.name },
              ),
            );

            const graph = graphFromMaps(
              readFileSkeleton(db, snapshot.name),
              {},
              { root: snapshot.path },
              { repo: snapshot.name },
            );

            graph.sql = { db, repo: snapshot.name };
            stored.push(graph);
          }

          const sql = indexFromMaps(stored, { root });
          sql.db = db;

          for (const src of [indexFromMaps(memory, { root }), sql]) {
            const importedUsage = graphQuery(src, {
              file: `index.${extension}`,
              symbol: "a",
              repo: "lib",
            });

            assert.ok(
              importedUsage.sites.every((site) => site.role !== "decl"),
            );

            const imported = importedUsage.sites.filter(
              (site) => site.role === "call",
            );

            const local = graphQuery(src, {
              file: `index.${extension}`,
              symbol: "a",
              repo: "other",
            }).sites.filter((site) => site.role === "call");

            assert.equal(imported.length, 1);
            assert.equal(imported[0]!.repo, "app");

            const importDeclaration = maps.app![
              `index.${extension}`
            ]!.facts.find(
              (fact) =>
                fact.role === "decl" && fact.name === "a" && fact.importBinding,
            );

            const provider = maps.lib![`index.${extension}`]!.facts.find(
              (fact) => fact.role === "decl" && fact.name === "a",
            );

            assert.ok(importDeclaration);
            assert.ok(provider);

            assert.deepEqual(imported[0]!.binding, {
              file: `index.${extension}`,
              symbol: importDeclaration.symbol,
            });

            assert.deepEqual(importDeclaration.origin, {
              repo: "lib",
              file: `index.${extension}`,
              symbol: provider.symbol,
            });

            assert.equal(local.length, 1);
            assert.equal(local[0]!.repo, "other");
            assert.equal(local[0]!.binding?.repo, undefined);

            const wrapped = graphQuery(src, {
              file: `index.${extension}`,
              symbol: "work",
              repo: "lib",
            }).sites.filter(
              (site) => site.role === "call" && site.name === "wrapped",
            );

            assert.deepEqual(wrapped.map((site) => site.repo).sort(), [
              "app",
              "other",
            ]);
          }

          removeUnselectedRepos(db, ["app", "other"]);

          const retained = readFactsMap(db, "app")[`index.${extension}`]!.facts;

          const importedBinding = retained.find(
            (fact) =>
              fact.role === "decl" && fact.name === "a" && fact.importBinding,
          );

          const call = retained.find((fact) => fact.role === "call");

          assert.ok(importedBinding);
          assert.ok(call);

          assert.deepEqual(call.binding, {
            file: `index.${extension}`,
            symbol: importedBinding.symbol,
          });

          assert.equal(importedBinding.origin, undefined);
          assert.equal(call.origin, undefined);
        }

        finally {
          db.close();
        }
      },
    );
  });

  it(`counts test declarations used only through call bindings in maps and SQLite (${extension})`, async () => {
    const file = `entry.test.${extension}`;

    await withIndexedSources(
      {
        [file]:
          "function work() {}\nconst used = work;\nused();\nconst unused = work;\n",
      },
      async (sources) => {
        const results = [];

        for (const src of sources) {
          const hidden = unusedForFile(src, file);

          assert.deepEqual(hidden.counts, { prod: 0, test: 1 });
          assert.deepEqual(hidden.hits ?? [], []);

          results.push(hidden);
        }

        assert.deepEqual(results[0], results[1]);
      },
    );
  });
}
