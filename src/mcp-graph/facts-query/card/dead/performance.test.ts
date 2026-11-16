/** Большой каталог не должен обходить весь граф заново для каждого объявления. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { batchGraph, withSqlGraph } from "../../batch-read/fixture.ts";
import { decl, project } from "../fixture.ts";

it("reuses the export lookup across declarations within one dead query", async () => {
  const scans: number[] = [];

  for (const count of [5, 50]) {
    const names = Array.from(
      { length: count },
      (_, index) => `candidate${index}`,
    );

    const graph = project({
      "target.js": {
        facts: names.map((name, index) =>
          decl(
            "target.js",
            name,
            index + 1,
          ),
        ),
        exports: names,
      },
      "unrelated.js": [],
    });

    let enumerations = 0;

    graph.fileMap = new Proxy(graph.fileMap, {
      ownKeys(target) {
        enumerations++;

        return Reflect.ownKeys(target);
      },
    });

    const text = await runCardTool(
      graph,
      "dead",
      { queries: [{ src: "target.js", more: "all" }] },
    );

    for (const name of names) {
      assert.match(
        text,
        new RegExp(`\\b${name} (?:unused-export|no-usages)\\b`),
      );
    }

    scans.push(enumerations);
  }

  const [small = 0, large = 0] = scans;

  assert.ok(large <= small + 2, `graph enumerations: ${small} → ${large}`);
});

it("loads declaration metadata without reading every fact in selected files", async () => {
  const graph = batchGraph({ calls: true });
  const args = { queries: [{ src: ".", more: "all" }] };

  const expected = await runCardTool(
    graph,
    "dead",
    args,
  );

  await withSqlGraph(graph, async ({ index, reads }) => {
    assert.equal(
      await runCardTool(
        index,
        "dead",
        args,
      ),
      expected,
    );

    const fullFiles = reads.filter((sql) => {
      const text = sql.replace(/\s+/g, " ");

      return (
        text.includes("WHERE f.repo = ? AND f.file = ?") &&
        !text.includes("f.role = 'decl'")
      );
    });

    assert.equal(
      fullFiles.length,
      0,
      "dead read complete fact files",
    );
  });
});

it("rebuilds the export lookup for a new published view", async () => {
  const graph = project({
    "target.js": {
      facts: [
        decl(
          "target.js",
          "target",
          1,
        ),
      ],
      exports: ["target"],
    },
    "barrel.js": [],
    "entry.js": [],
  });

  const args = { queries: [{ src: "target.js" }] };

  const before = await runCardTool(
    graph,
    "dead",
    args,
  );

  assert.match(before, /target unused-export/);

  const barrel = graph.fileMap["barrel.js"];

  assert.ok(barrel);
  barrel.exports.target = { file: "target.js", line: 1 };

  barrel.in.push({
    from: "entry.js",
    kind: "import",
    specifiers: ["target"],
    line: 1,
  });

  graph.meta.version = "updated-exports";

  const after = await runCardTool(
    graph,
    "dead",
    args,
  );

  assert.match(after, /dead prod=0 test=0/);
});
