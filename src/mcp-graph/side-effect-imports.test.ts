import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import { buildFactsMap } from "../code-index/fact-graph";
import { buildFileGraph } from "../code-index/file-graph";
import { buildRepoIndex } from "../code-index/file-graph/repo";
import { createJavascriptPack } from "../code-index/lang";
import { openIndex, readFileSkeleton, writeRepo } from "../sqlite/store";
import { withFixture, withRepoFixtures } from "../test/pipeline.ts";
import { graphQuery, resolveQuery, resolvePointsQuery } from "./facts-query";
import { findCard } from "./facts-query/card/find/index.ts";
import { asIndex, graphFromMaps, indexFromMaps } from "./load";
import { collectUnusedCatalog } from "./facts-query/sites/unused/model";
import { withQueryRead } from "./store";
import type { GraphData, QuerySource } from "./types";

function graphOf(files: Record<string, string>) {
  return withFixture(files, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const factsMap = buildFactsMap(fileMap, { deferTypes: true });

    return graphFromMaps(
      fileMap,
      factsMap,
      { root },
    );
  });
}

async function withSqlSource(
  graph: GraphData,
  run: (source: QuerySource) => void | Promise<void>,
) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "side-effect-mcp-"));
  const db = openIndex(path.join(directory, "index.sqlite"));

  try {
    writeRepo(
      db,
      "app",
      {
        fileMap: graph.fileMap,
        factsMap: graph.factsMap,
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
      },
      { root: graph.meta.root, at: "fixture" },
    );

    const sqlGraph = graphFromMaps(
      readFileSkeleton(db, "app"),
      {},
      graph.meta,
    );

    sqlGraph.sql = { db, repo: "app" };

    const index = indexFromMaps([sqlGraph], {
      root: graph.meta.root,
      roots: [{ name: "app", path: graph.meta.root }],
    });

    index.db = db;
    await run(index);
    assert.deepEqual(sqlGraph.factsMap, {});
  }

  finally {
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function assertFileTarget(
  source: QuerySource,
  importer: string,
  target: string,
  repo?: string,
  targetRepo?: string,
) {
  const query = { file: importer, line: 1, ...(repo ? { repo } : {}) };
  const resolved = resolveQuery(source, query);

  assert.equal(resolved.error, undefined);

  assert.deepEqual(resolved.of, {
    file: target,
    name: target,
    role: "file",
    line: 0,
    ...(targetRepo ? { repo: targetRepo } : {}),
  });

  const found = await resolvePointsQuery(source, query);

  assert.equal(found.why, undefined);
  assert.deepEqual(found.hits, [resolved.of]);

  const card = await findCard(source, query);

  assert.match(card, new RegExp(`${target.replace(/\./g, "\\.")}.*file`));
  assert.doesNotMatch(card, /no-name|\/function|\/import/);
}

for (const extension of ["js", "ts"]) {
  it(`navigates multiline side-effect imports through maps and SQL (${extension})`, async () => {
    const target = `setup.${extension}`;
    const importer = `entry.${extension}`;

    const graph = graphOf({
      [importer]: `import\n  "./${target}";`,
      [target]: "",
    });

    const check = async (source: QuerySource) => {
      for (const query of [
        { file: importer, line: 1 },
        { file: importer, line: 2 },
        { file: importer, line: 2, column: 4 },
      ]) {
        const result = await resolvePointsQuery(source, query);

        assert.equal(result.why, undefined);

        assert.deepEqual(result.hits, [
          { file: target, name: target, line: 0, role: "file" },
        ]);
      }
    };

    await check(graph);
    await withSqlSource(graph, check);
  });

  it(`uses import ranges to select same-line targets and declarations (${extension})`, async () => {
    const target = `setup.${extension}`;
    const importer = `entry.${extension}`;
    const code = `import "./${target}"; export function run() {}`;
    const graph = graphOf({ [importer]: code, [target]: "" });

    const check = async (source: QuerySource) => {
      for (const column of [1, code.indexOf(target) + 1]) {
        const result = await resolvePointsQuery(source, {
          file: importer,
          line: 1,
          column,
        });

        assert.equal(result.hits[0]?.file, target);
        assert.equal(result.hits[0]?.role, "file");
        assert.equal(result.hits[0]?.symbol, undefined);
      }

      const declaration = await resolvePointsQuery(source, {
        file: importer,
        line: 1,
        column: code.indexOf("run") + 1,
      });

      assert.equal(declaration.hits[0]?.file, importer);
      assert.equal(declaration.hits[0]?.name, "run");
      assert.equal(declaration.hits[0]?.role, "decl");
    };

    await check(graph);
    await withSqlSource(graph, check);
  });

  for (const repeated of [false, true]) {
    it(`selects each import by column on a shared line (${extension}, repeated=${repeated})`, async () => {
      const first = `first.${extension}`;
      const second = repeated ? first : `second.${extension}`;
      const importer = `entry.${extension}`;
      const firstStatement = `import "./${first}";`;
      const code = `${firstStatement} import "./${second}";`;
      const graph = graphOf({ [importer]: code, [first]: "", [second]: "" });

      const check = async (source: QuerySource) => {
        for (const [column, target] of [
          [1, first],
          [firstStatement.length + 2, second],
        ] as const) {
          const result = await resolvePointsQuery(source, {
            file: importer,
            line: 1,
            column,
          });

          assert.equal(result.why, undefined);

          assert.deepEqual(result.hits, [
            { file: target, name: target, line: 0, role: "file" },
          ]);
        }
      };

      await check(graph);
      await withSqlSource(graph, check);
    });
  }

  for (const body of ["", "globalThis.fixture = true;", "export {};"]) {
    it(`navigates side-effect imports to files without symbols (${extension}, ${body || "empty"})`, async () => {
      const target = `setup.${extension}`;
      const importer = `app.${extension}`;

      const graph = graphOf({
        [target]: body,
        [importer]: `import "./${target}";`,
      });

      await assertFileTarget(
        graph,
        importer,
        target,
      );

      const consumers = graphQuery(graph, { file: target, view: "import" });

      assert.deepEqual(consumers.sites, [
        {
          file: importer,
          line: 1,
          role: "import",
          name: target,
          sideEffect: true,
          origin: { file: target },
        },
      ]);

      assert.deepEqual(
        graphQuery(graph, { file: target }).sites,
        consumers.sites,
      );
    });
  }

  it(`keeps side-effect file dependencies separate from named and namespace consumers (${extension})`, () => {
    const target = `setup.${extension}`;

    const graph = graphOf({
      [target]: "export function foo() {}",
      [`side.${extension}`]: `import "./${target}";`,
      [`mixed.${extension}`]: `import "./${target}";\nimport { foo } from "./${target}";`,
      [`namespace.${extension}`]: `import "./${target}";\nimport * as setup from "./${target}";`,
    });

    const symbolConsumers = graphQuery(graph, {
      file: target,
      symbol: "foo",
      view: "import",
    });

    assert.deepEqual(
      symbolConsumers.sites.map((site) => [site.file, site.line, site.name]),
      [
        [`mixed.${extension}`, 2, "foo"],
        [`namespace.${extension}`, 2, "foo"],
      ],
    );

    const imports = graphQuery(graph, { file: target, view: "import" });

    assert.equal(imports.sites.filter((site) => site.sideEffect).length, 3);
    assert.equal(imports.sites.filter((site) => site.name === "foo").length, 2);

    const sideOnly = graphOf({
      [target]: "export function foo() {}",
      [`side.${extension}`]: `import "./${target}";`,
    });

    assert.equal(
      graphQuery(sideOnly, { file: target, symbol: "foo" }).count,
      0,
    );

    assert.equal(
      collectUnusedCatalog(sideOnly, [{ id: target, graph: sideOnly }]).hits[0]
        ?.name,
      "foo",
    );
  });

  it(`preserves side-effect navigation and usage through the SQL slice (${extension})`, async () => {
    const target = `setup.${extension}`;
    const importer = `app.${extension}`;

    const graph = graphOf({
      [target]: "export function foo() {}",
      [importer]: `import "./${target}";`,
    });

    await withSqlSource(graph, async (index) => {
      await assertFileTarget(
        index,
        importer,
        target,
      );

      for (const query of [
        { file: target, view: "import" as const },
        { file: target, symbol: "foo" },
      ]) {
        assert.deepEqual(graphQuery(index, query), graphQuery(graph, query));
      }

      const catalog = (source: QuerySource) =>
        withQueryRead(() =>
          collectUnusedCatalog(
            source,
            asIndex(source).graphs.map((graph) => ({ id: target, graph })),
          ),
        );

      assert.deepEqual(catalog(index), catalog(graph));
    });
  });

  for (const body of ["", "export function foo() {};"]) {
    it(`preserves file dependencies through a side-effect import of a barrel (${extension}, ${body || "empty"})`, async () => {
      const target = `setup.${extension}`;
      const barrel = `barrel.${extension}`;
      const importer = `entry.${extension}`;

      const graph = graphOf({
        [target]: body,
        [barrel]: `export * from "./${target}";`,
        [importer]: `import "./${barrel}";`,
      });

      const expected = [
        {
          file: importer,
          role: "import",
          name: target,
          line: 1,
          sideEffect: true,
          origin: { file: target },
        },
      ];

      for (const query of [
        { file: target, view: "import" as const },
        { file: target },
      ]) {
        assert.deepEqual(graphQuery(graph, query).sites, expected);
      }

      assert.deepEqual(
        graphQuery(graph, { file: target, symbol: "foo", view: "import" })
          .sites,
        [],
      );

      await withSqlSource(graph, (index) => {
        for (const query of [
          { file: target, view: "import" as const },
          { file: target },
          { file: target, symbol: "foo", view: "import" as const },
        ]) {
          assert.deepEqual(graphQuery(index, query), graphQuery(graph, query));
        }
      });
    });
  }
}

it("navigates to a side-effect target in another repository", async () => {
  const source = withRepoFixtures(
    {
      app: { "entry.ts": 'import "lib/setup.ts";' },
      lib: { "setup.ts": "" },
    },
    (directories) => {
      const { snapshots } = buildRepoIndex(
        [
          { path: directories.app!, name: "app" },
          { path: directories.lib!, name: "lib" },
        ],
        createJavascriptPack,
      );

      return indexFromMaps(
        snapshots.map((snapshot) =>
          graphFromMaps(
            snapshot.fileMap,
            {},
            { root: snapshot.path },
            {
              repo: snapshot.name,
            },
          ),
        ),
        { root: path.dirname(directories.app!) },
      );
    },
  );

  await assertFileTarget(
    source,
    "entry.ts",
    "setup.ts",
    "app",
    "lib",
  );
});

it("keeps target repositories and file roles in ambiguous import navigation", async () => {
  const source = withRepoFixtures(
    {
      firstApp: { "entry.ts": 'import "firstLib/setup.ts";' },
      secondApp: { "entry.ts": 'import "secondLib/setup.ts";' },
      firstLib: { "setup.ts": "" },
      secondLib: { "setup.ts": "" },
    },
    (directories) => {
      const { snapshots } = buildRepoIndex(
        Object.entries(directories).map(([name, root]) => ({
          name,
          path: root,
        })),
        createJavascriptPack,
      );

      return indexFromMaps(
        snapshots.map((snapshot) =>
          graphFromMaps(
            snapshot.fileMap,
            {},
            { root: snapshot.path },
            {
              repo: snapshot.name,
            },
          ),
        ),
        { root: "" },
      );
    },
  );

  const result = await resolvePointsQuery(source, {
    file: "entry.ts",
    line: 1,
  });

  assert.equal(result.why?.reason, "no-edge");

  assert.deepEqual(
    result.hits.map((hit) => [hit.file, hit.role, hit.repo]),
    [
      ["setup.ts", "file", "firstLib"],
      ["setup.ts", "file", "secondLib"],
    ],
  );
});

it("preserves foreign targets when several importers each have ambiguous imports", async () => {
  const imports = 'import "firstLib/a.ts"; import "secondLib/b.ts";';

  const source = withRepoFixtures(
    {
      firstApp: { "entry.ts": imports },
      secondApp: { "entry.ts": imports },
      firstLib: { "a.ts": "" },
      secondLib: { "b.ts": "" },
    },
    (directories) => {
      const { snapshots } = buildRepoIndex(
        Object.entries(directories).map(([name, root]) => ({
          name,
          path: root,
        })),
        createJavascriptPack,
      );

      return indexFromMaps(
        snapshots.map((snapshot) =>
          graphFromMaps(
            snapshot.fileMap,
            {},
            { root: snapshot.path },
            {
              repo: snapshot.name,
            },
          ),
        ),
        { root: "" },
      );
    },
  );

  const result = await resolvePointsQuery(source, {
    file: "entry.ts",
    line: 1,
  });

  assert.equal(result.why?.reason, "no-edge");

  assert.deepEqual(
    result.hits.map((hit) => [hit.file, hit.role, hit.repo]),
    [
      ["a.ts", "file", "firstLib"],
      ["b.ts", "file", "secondLib"],
      ["a.ts", "file", "firstLib"],
      ["b.ts", "file", "secondLib"],
    ],
  );
});

it("returns all file targets when side-effect imports share a line", async () => {
  const graph = graphOf({
    "entry.ts": 'import "./first.ts"; import "./second.ts";',
    "first.ts": "",
    "second.ts": "",
  });

  const result = await resolvePointsQuery(graph, { file: "entry.ts", line: 1 });

  assert.equal(result.why?.reason, "no-edge");

  assert.deepEqual(
    result.hits.map((hit) => hit.file),
    ["first.ts", "second.ts"],
  );

  assert.ok(result.hits.every((hit) => hit.role === "file" && !hit.symbol));
});

it("navigates repeated side-effect imports on each statement line", async () => {
  const graph = graphOf({
    "entry.ts": 'import "./setup.ts";\nimport "./setup.ts";',
    "setup.ts": "",
  });

  for (const line of [1, 2]) {
    const result = await resolvePointsQuery(graph, { file: "entry.ts", line });

    assert.equal(result.why, undefined);

    assert.deepEqual(result.hits, [
      { file: "setup.ts", name: "setup.ts", line: 0, role: "file" },
    ]);
  }
});

it("preserves declaration navigation beside an import on the same line", async () => {
  const code = 'import "./setup.js"; export function run() {}';
  const graph = graphOf({ "entry.js": code, "setup.js": "" });

  const result = await resolvePointsQuery(graph, {
    file: "entry.js",
    line: 1,
    column: code.indexOf("run") + 1,
  });

  assert.equal(result.hits[0]?.file, "entry.js");
  assert.equal(result.hits[0]?.name, "run");
  assert.equal(result.hits[0]?.role, "decl");

  const withoutColumn = await resolvePointsQuery(graph, {
    file: "entry.js",
    line: 1,
  });

  assert.equal(withoutColumn.why?.reason, "no-edge");

  assert.deepEqual(
    withoutColumn.hits.map((hit) => [hit.file, hit.role]),
    [
      ["entry.js", "decl"],
      ["setup.js", "file"],
    ],
  );
});
