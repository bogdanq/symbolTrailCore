import assert from "node:assert/strict";
import { it } from "node:test";
import { printSiteList, type SitePrint, type SitePrintSpec } from "../group.ts";

function listSpec(options: Partial<SitePrintSpec> = {}): SitePrintSpec {
  return {
    hoist: [],
    pad: 0,
    fileLine: (file) => file,
    leaf: (site) => site.name,
    ...options,
  };
}

it("merges many distinct names with linear name reads through the public list renderer", () => {
  const names = Array.from({ length: 2_000 }, (_, index) => `name${index}`);

  let reads = 0;

  const sites: SitePrint[] = names.map((name, index) => ({
    file: "a.js",
    line: 1,
    column: index + 1,
    role: "call",
    snippet: "shared source line",
    get name() {
      reads++;

      return name;
    },
  }));

  const lines = printSiteList(sites, listSpec({ mergeSnippet: true }));

  assert.deepEqual(lines, ["a.js", `  1:1 ${names.join(" ")}`]);
  assert.ok(reads <= names.length * 4, `${reads} name reads`);
});

it("keeps the first occurrence column of duplicate names before sorting merged names", () => {
  const sites: SitePrint[] = [
    { name: "late", column: 30 },
    { name: "early", column: 10 },
    { name: "late", column: 1 },
  ].map((site) => ({
    ...site,
    file: "a.js",
    line: 1,
    role: "call",
    snippet: "shared source line",
  }));

  assert.deepEqual(printSiteList(sites, listSpec({ mergeSnippet: true })), [
    "a.js",
    "  1:10 early late",
  ]);

  assert.deepEqual(
    sites.map((site) => site.name),
    ["late", "early", "late"],
  );
});

it("renders an unmarked leaf once while preserving the shorter packed output", () => {
  let renders = 0;

  const sites: SitePrint[] = [1, 2, 3].map((line) => ({
    file: "a.js",
    line,
    role: "call",
    name: "target",
  }));

  const text = "a shared description of the selected declaration";

  const lines = printSiteList(
    sites,
    listSpec({
      collapseSame: true,
      leaf: () => {
        renders++;

        return text;
      },
    }),
  );

  assert.deepEqual(lines, ["a.js", `  1 2 3 ${text}`]);
  assert.equal(renders, sites.length);
});

it("preserves separate marked leaf text when packing its unmarked form is longer", () => {
  const ranges = ["@10-12", "@20-22"];
  const rendered: (string | undefined)[] = [];

  const sites: SitePrint[] = ranges.map((range) => ({
    file: "a.js",
    line: 2,
    role: "call",
    name: "target",
    range,
  }));

  const lines = printSiteList(
    sites,
    listSpec({
      collapseSame: true,
      leaf: (site) => {
        rendered.push(site.range);

        return site.range
          ? "original"
          : "long unmarked description ".repeat(20);
      },
    }),
  );

  assert.deepEqual(lines, ["a.js", "  2 original", "  2 original"]);
  assert.deepEqual(rendered, [undefined, ranges[0], undefined, ranges[1]]);
});
