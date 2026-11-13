import assert from "node:assert/strict";
import { it } from "node:test";
import { completeCycles } from "./delivery.ts";
import { DEPTH, deepSource, fileId } from "./fixtures.ts";
import { file } from "../../facts-query/fixtures.ts";
import { graphFromMaps } from "../../load.ts";

for (const kind of ["files", "federated", "repo"] as const) {
  for (const ring of [false, true]) {
    it(`cycles handles a ${DEPTH}-node ${kind} ${ring ? "ring" : "chain"}`, async () => {
      const source = deepSource(kind, ring);

      source.meta.version = "deep-cycles";

      const query = kind === "repo" ? { scope: "repo" } : {};
      const result = await completeCycles(source, query);

      if (!ring) {
        assert.equal(
          result.text,
          kind === "repo" ? "cycles repo 0" : "cycles 0",
        );

        return;
      }

      const expected = [
        kind === "repo" ? `cycles repo ${DEPTH}` : `cycles ${DEPTH}`,
      ];

      for (let index = 0; index < DEPTH; index++) {
        const next = (index + 1) % DEPTH;

        if (kind !== "repo" && index > 0) expected.push("");

        if (kind === "federated" && index % (DEPTH / 2) === 0)
          expected.push(index === 0 ? "repo a" : "repo b");

        const from = kind === "repo" ? fileId(index) : `${fileId(index)}:1`;
        const cross = kind === "federated" && (index + 1) % (DEPTH / 2) === 0;
        const targetRepo = next === 0 ? "a" : "b";
        const suffix = cross ? ` repo ${targetRepo}` : "";

        expected.push(` ${from} → ${fileId(next)}${suffix}`);
      }

      assert.ok(result.pages > 1);
      assert.equal(result.text, expected.join("\n"));
    });
  }
}

it("cycles keeps branching components and self-loops separate from outgoing paths", async () => {
  const targets: Record<string, string[]> = {
    "a.js": ["b.js", "c.js", "sink.js"],
    "b.js": ["d.js"],
    "c.js": ["d.js"],
    "d.js": ["a.js", "f.js"],
    "e.js": ["e.js"],
    "f.js": ["g.js"],
    "g.js": ["f.js"],
    "sink.js": [],
    "isolated.js": [],
  };

  const fileMap = Object.fromEntries(
    Object.entries(targets).map(([id, out]) => [
      id,
      file(id, {
        out: out.map((to, index) => ({
          to,
          kind: "import",
          specifiers: [],
          line: index + 1,
        })),
      }),
    ]),
  );

  const graph = graphFromMaps(
    fileMap,
    {},
    { root: "/fixture" },
  );

  const component = [
    " a.js",
    "  1 → b.js",
    "",
    "  2 → c.js",
    "",
    " b.js:1 → d.js",
    "",
    " c.js:1 → d.js",
    "",
    " d.js:1 → a.js",
  ];

  assert.equal(
    (await completeCycles(graph, {})).text,
    [
      "cycles 8",
      ...component,
      "",
      " e.js:1 → e.js",
      "",
      " f.js:1 → g.js",
      "",
      " g.js:1 → f.js",
    ].join("\n"),
  );

  assert.equal(
    (await completeCycles(graph, { file: "d.js" })).text,
    ["cycles 5", ...component].join("\n"),
  );
});
