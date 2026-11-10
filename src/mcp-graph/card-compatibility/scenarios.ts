/** Публичные запросы сохраняют варианты, ошибки и обе разновидности продолжений. */
import { SHA } from "./fixture.ts";

export type Request = { tool: string; args: Record<string, unknown> };
export type Scenario = Request & { name: string };

const selected = { file: "area/api.js", symbol: "target", repo: "alpha" };

function scenario(
  name: string,
  tool: string,
  query: Record<string, unknown>,
): Scenario {
  return { name, tool, args: { queries: [query] } };
}

export const SCENARIOS: Scenario[] = [
  scenario(
    "callers-symbol",
    "callers",
    selected,
  ),
  scenario(
    "callers-file",
    "callers",
    { file: "area/api.js", repo: "alpha" },
  ),
  scenario(
    "callers-library",
    "callers",
    { file: "library.js", symbol: "childForFieldName", line: 2, repo: "alpha" },
  ),
  scenario(
    "callers-library-all",
    "callers",
    {
      file: "library.js",
      symbol: "childForFieldName",
      line: 2,
      repo: "alpha",
      more: "all",
    },
  ),
  scenario(
    "callers-subset",
    "callers",
    { ...selected, more: "area/use.js" },
  ),
  scenario(
    "callees-symbol",
    "callees",
    selected,
  ),
  scenario(
    "callees-binding",
    "callees",
    { ...selected, symbol: "callbackHost" },
  ),
  scenario(
    "callees-selection-pages",
    "callees",
    { file: "area/bulk.js", symbol: "driver", repo: "alpha" },
  ),
  scenario(
    "callees-content-pages",
    "callees",
    { file: "long.js", symbol: "longHost", repo: "alpha" },
  ),
  scenario(
    "find-points",
    "find",
    { name: "target", raw: true },
  ),
  scenario(
    "find-callers",
    "find",
    { name: "unused", repo: "alpha" },
  ),
  scenario(
    "find-annotated",
    "find",
    { issue: "GRAPH-12" },
  ),
  scenario(
    "find-sha",
    "find",
    { sha: SHA },
  ),
  scenario(
    "find-occurrence",
    "find",
    { file: "area/use.js", line: 3, column: 3, repo: "alpha", raw: true },
  ),
  scenario(
    "shape-selection-pages",
    "shape",
    { name: "target", argsCount: 0 },
  ),
  scenario(
    "shape-exact",
    "shape",
    { name: "target", form: "target(value)", repo: "alpha" },
  ),
  scenario(
    "dead-catalog-pages",
    "dead",
    { repo: "alpha" },
  ),
  scenario(
    "dead-symbol",
    "dead",
    selected,
  ),
  scenario(
    "dead-unused",
    "dead",
    { ...selected, symbol: "unused" },
  ),
  scenario(
    "dead-no-uses",
    "dead",
    { file: "orphan.js", symbol: "orphan0", repo: "alpha" },
  ),
  scenario(
    "cycles-files",
    "cycles",
    {},
  ),
  scenario(
    "cycles-repos",
    "cycles",
    { scope: "repo" },
  ),
  scenario(
    "map-section-pages",
    "map",
    { prefix: "area" },
  ),
  scenario(
    "map-all",
    "map",
    { prefix: "area", repo: "alpha", more: "all" },
  ),
  scenario(
    "review-diff",
    "review",
    { files: ["area/api.js"], repo: "alpha" },
  ),
  scenario(
    "review-scope",
    "review",
    { files: ["area/api.js", "long.js"], repo: "alpha" },
  ),
  scenario(
    "review-no-diff",
    "review",
    { files: ["area/use.js"], repo: "alpha" },
  ),
  scenario(
    "review-ambiguous",
    "review",
    { files: ["area/api.js"] },
  ),
  scenario(
    "review-missing",
    "review",
    { files: ["missing.js"], repo: "alpha" },
  ),
  ...[
    ["callers", { file: "missing.js", symbol: "missing", repo: "alpha" }],
    ["callees", { file: "area/api.js", symbol: "missing", repo: "alpha" }],
    ["find", { name: "missing" }],
    ["shape", { name: "missing" }],
    ["dead", { file: "missing.js", repo: "alpha" }],
    ["cycles", { file: "area/api.js", repo: "alpha" }],
    ["map", { prefix: "missing" }],
    ["review", { files: ["area/api.js"], repo: "missing" }],
  ].map(([tool, query]) =>
    scenario(
      `${tool}-empty`,
      tool as string,
      query as Record<string, unknown>,
    ),
  ),
  ...[
    "callers",
    "callees",
    "find",
    "shape",
    "dead",
    "cycles",
    "map",
    "review",
  ].map((tool) => ({
    name: `${tool}-validation`,
    tool,
    args: { queries: [] },
  })),
  {
    name: "batch-content-pages",
    tool: "callees",
    args: {
      queries: [
        { file: "long.js", symbol: "longHost", repo: "alpha" },
        { file: "long.js", symbol: "longHost", repo: "alpha" },
        { file: "missing.js", symbol: "missing", repo: "beta" },
      ],
    },
  },
  ...[
    ["callers", selected],
    ["find", { name: "helper", raw: true }],
    ["shape", { name: "target", argsCount: 1, repo: "alpha" }],
    ["dead", { ...selected, symbol: "unused" }],
    ["cycles", { file: "cycle-a.js", repo: "alpha" }],
    ["map", { prefix: "cycle", repo: "alpha" }],
    ["review", { files: ["area/use.js"], repo: "alpha" }],
  ].map(([tool, query]) => ({
    name: `${tool}-batch`,
    tool: tool as string,
    args: { queries: [query, query] },
  })),
  ...[
    ["callers", selected],
    ["callees", selected],
    ["find", { name: "target" }],
    ["shape", { name: "target" }],
    ["dead", selected],
    ["cycles", {}],
    ["map", { prefix: "area" }],
    ["review", { files: ["area/api.js"], repo: "alpha" }],
  ].flatMap(([tool, query]) => [
    scenario(
      `${tool}-invalid-cursor`,
      tool as string,
      { ...(query as Record<string, unknown>), more: "page:unsupported" },
    ),
    {
      name: `${tool}-batch-invalid-field`,
      tool: tool as string,
      args: {
        queries: [
          query,
          { ...(query as Record<string, unknown>), unexpected: true },
        ],
      },
    },
  ]),
];
