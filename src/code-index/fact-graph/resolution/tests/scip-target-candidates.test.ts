/** SCIP сохраняет все цели токена и различает одинаковые имена на одной строке. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";

function occurrence(
  lines: string[],
  line: number,
  name: string,
  symbol: string,
  definition = false,
  from = 0,
) {
  const column = lines[line]!.indexOf(name, from);
  assert.ok(column >= 0);

  return {
    range: [line, column, column + name.length],
    symbol,
    ...(definition ? { symbol_roles: 1 } : {}),
  };
}

for (const extension of ["js", "ts"]) {
  it(`preserves indexed SCIP candidates and distinct same-line tokens (${extension})`, () => {
    const file = `entry.${extension}`;
    const parameter = extension === "ts" ? "value: any" : "value";

    const lines = [
      "export function first() {}",
      "export function second() {}",
      `export function inspect(${parameter}) {`,
      "  value.run(); value.run();",
      "  value.partial();",
      "}",
    ];

    const occurrences = [
      occurrence(
        lines,
        0,
        "first",
        "first",
        true,
      ),
      occurrence(
        lines,
        1,
        "second",
        "second",
        true,
      ),
      occurrence(
        lines,
        3,
        "run",
        "first",
      ),
      occurrence(
        lines,
        3,
        "run",
        "second",
      ),
      occurrence(
        lines,
        3,
        "run",
        "first",
      ),
      occurrence(
        lines,
        3,
        "run",
        "first",
        false,
        15,
      ),
      occurrence(
        lines,
        4,
        "partial",
        "first",
      ),
      occurrence(
        lines,
        4,
        "partial",
        "unknown",
      ),
    ];

    withFixture(
      {
        [file]: lines.join("\n"),
        "index.scip.json": JSON.stringify({
          documents: [{ relative_path: file, occurrences }],
        }),
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const map = buildFactsMap(fileMap);
        const facts = map[file]!.facts;

        const calls = facts.filter((fact) => fact.role === "call");

        const runs = calls.filter((fact) => fact.name === "run");

        const first = facts.find((fact) => fact.name === "first");

        assert.equal(runs.length, 2);
        assert.equal(runs[0]?.origin, undefined);
        assert.equal(runs[0]?.targetCandidates?.reason, "scip");
        assert.equal(runs[0]?.targetCandidates?.complete, true);
        assert.equal(runs[0]?.targetCandidates?.targets.length, 2);
        assert.equal(runs[1]?.targetCandidates, undefined);
        assert.equal(runs[1]?.origin?.symbol, first?.symbol);

        const partial = calls.find((fact) => fact.name === "partial");

        assert.equal(partial?.origin, undefined);
        assert.equal(partial?.targetCandidates?.complete, false);
        assert.equal(partial?.targetCandidates?.targets.length, 1);
      },
    );
  });
}

it("retains multiple indexed definitions of one SCIP symbol", () => {
  const lines = [
    "export function first() {}",
    "export function second() {}",
    "export function inspect(value) { value.run(); }",
  ];

  withFixture(
    {
      "entry.js": lines.join("\n"),
      "index.scip.json": JSON.stringify({
        documents: [
          {
            relative_path: "entry.js",
            occurrences: [
              occurrence(
                lines,
                0,
                "first",
                "shared",
                true,
              ),
              occurrence(
                lines,
                1,
                "second",
                "shared",
                true,
              ),
              occurrence(
                lines,
                2,
                "run",
                "shared",
              ),
            ],
          },
        ],
      }),
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const call = buildFactsMap(fileMap)["entry.js"]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "run",
      );

      assert.equal(call?.origin, undefined);
      assert.equal(call?.targetCandidates?.targets.length, 2);
      assert.equal(call?.targetCandidates?.complete, true);
    },
  );
});

it("keeps a partially mapped SCIP symbol as a partial singleton", () => {
  const lines = [
    "export function first() {}",
    "// missing declaration",
    "export function inspect(value) { value.run(); }",
  ];

  withFixture(
    {
      "entry.js": lines.join("\n"),
      "index.scip.json": JSON.stringify({
        documents: [
          {
            relative_path: "entry.js",
            occurrences: [
              occurrence(
                lines,
                0,
                "first",
                "shared",
                true,
              ),
              occurrence(
                lines,
                1,
                "missing",
                "shared",
                true,
              ),
              occurrence(
                lines,
                2,
                "run",
                "shared",
              ),
            ],
          },
        ],
      }),
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const call = buildFactsMap(fileMap)["entry.js"]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "run",
      );

      assert.equal(call?.origin, undefined);
      assert.equal(call?.targetCandidates?.targets.length, 1);
      assert.equal(call?.targetCandidates?.complete, false);
    },
  );
});

it("scopes SCIP local symbol IDs to their own document", () => {
  const files = ["a", "b"].map((name) => ({
    file: `${name}.js`,
    lines: [
      `export function ${name}() {}`,
      `export function inspect${name}(value) { value.run(); }`,
    ],
    name,
  }));

  withFixture(
    {
      ...Object.fromEntries(
        files.map(({ file, lines }) => [file, lines.join("\n")]),
      ),
      "index.scip.json": JSON.stringify({
        documents: files.map(({ file, lines, name }) => ({
          relative_path: file,
          occurrences: [
            occurrence(
              lines,
              0,
              name,
              "local 0",
              true,
            ),
            occurrence(
              lines,
              1,
              "run",
              "local 0",
            ),
          ],
        })),
      }),
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap);

      for (const { file, name } of files) {
        const group = facts[file]!.facts;

        const declaration = group.find((fact) => fact.name === name);

        const call = group.find((fact) => fact.name === "run");

        assert.equal(call?.targetCandidates, undefined);

        assert.deepEqual(call?.origin, {
          file,
          symbol: declaration?.symbol,
        });
      }
    },
  );
});
