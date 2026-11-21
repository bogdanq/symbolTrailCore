import type { TestContext } from "node:test";
import { buildFactsMap, libCards } from "../../../src/code-index/fact-graph";
import { buildFileGraph } from "../../../src/code-index/file-graph";
import { createJavascriptPack } from "../../../src/code-index/lang";
import { graphFromMaps } from "../../../src/mcp-graph/load";
import { createFixture } from "../../../src/test/fixtures.ts";

function entrySource(extension: string): string {
  return [
    'import { guard, SymbolFlags } from "library";',
    'import * as fs from "node:fs";',
    ...(extension === "ts"
      ? [
          'import type { Config } from "library";',
          "export type Selected = Config;",
        ]
      : []),
    "export function run(value) {",
    "  guard(value);",
    "  const alias = guard;",
    "  alias(value);",
    "  const flag = SymbolFlags.Alias;",
    '  fs.readFileSync("input");',
    "  const member = fs.readFileSync;",
    '  member("input");',
    "  const filesystem = fs;",
    '  filesystem.readFileSync("alias");',
    "  return flag;",
    "}",
    'export function shadow(guard) { guard("local"); }',
  ].join("\n");
}

export function importedCallersFixture(test: TestContext, extension: string) {
  const file = `entry.${extension}`;

  const root = createFixture(test, {
    [file]: entrySource(extension),
    "node_modules/library/package.json":
      '{"name":"library","types":"index.d.ts"}',
    "node_modules/library/index.d.ts": [
      "export function guard(value: unknown): boolean;",
      "export enum SymbolFlags { Alias = 1 }",
      "export interface Config { enabled: boolean; }",
    ].join("\n"),
    "node_modules/@types/node/package.json":
      '{"name":"@types/node","types":"index.d.ts"}',
    "node_modules/@types/node/index.d.ts": [
      'declare module "node:fs" {',
      "  export function readFileSync(file: string): string;",
      "}",
    ].join("\n"),
  });

  const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
  const factsMap = buildFactsMap(fileMap);

  const graph = graphFromMaps(
    fileMap,
    factsMap,
    { root, version: "import-callers" },
    { libs: libCards(factsMap) },
  );

  return { file, root, graph };
}
