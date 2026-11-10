import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { buildFactsMaps } from "../../../src/code-index/fact-graph";
import { buildRepoIndex } from "../../../src/code-index/file-graph/repo";
import { createJavascriptPack } from "../../../src/code-index/lang";
import { calleesCard } from "../../../src/mcp-graph/facts-query/card";
import { graphFromMaps, indexFromMaps } from "../../../src/mcp-graph/load";
import type { QuerySource } from "../../../src/mcp-graph/types";
import { withRepoFixtures } from "../../../src/test/pipeline";
import {
  fixtureFiles,
  declaration,
  assertLocalBinding,
  assertCallers,
  withStoredGraphs,
} from "./support.ts";

describe("lazy component foreign imports", () => {
  for (const extension of ["js", "jsx", "tsx"]) {
    it(`resolves a lazy component through a foreign barrel (${extension})`, () => {
      withRepoFixtures(
        {
          lib: {
            "package.json": JSON.stringify({
              name: "widget-lib",
              exports: `./index.${extension}`,
            }),
            [`index.${extension}`]: `export { default } from "./component.${extension}";`,
            [`component.${extension}`]:
              "export default function Component() { return null; }",
          },
          app: fixtureFiles({
            [`app.${extension}`]: `import { lazy } from "react";
const Page = lazy(() => import("widget-lib"));
export function App() { return <Page />; }`,
          }),
        },
        (directories) => {
          const index = buildRepoIndex(
            [
              { name: "lib", path: directories.lib! },
              { name: "app", path: directories.app! },
            ],
            createJavascriptPack,
          );

          const catalog = buildFactsMaps(index.snapshots);
          const componentFile = `component.${extension}`;

          const component = declaration(
            catalog.lib!,
            componentFile,
            "Component",
          );

          const reference = catalog.app![`app.${extension}`]!.facts.find(
            (fact) =>
              fact.role === "ref" && fact.origin?.symbol === component.symbol,
          );

          assert.deepEqual(reference?.origin, {
            repo: "lib",
            file: componentFile,
            symbol: component.symbol,
          });

          assertLocalBinding(
            catalog.app!,
            `app.${extension}`,
            "Page",
            { repo: "lib", file: componentFile, symbol: component.symbol },
          );

          const graphs = index.snapshots.map((snapshot) =>
            graphFromMaps(
              snapshot.fileMap,
              catalog[snapshot.name]!,
              { root: snapshot.path },
              { repo: snapshot.name },
            ),
          );

          const source = indexFromMaps(graphs, index.meta);

          const verify = (selected: QuerySource) => {
            assertCallers(
              selected,
              componentFile,
              "Component",
              ["Page"],
              "lib",
            );

            const card = calleesCard(selected, {
              file: `app.${extension}`,
              symbol: "App",
              repo: "app",
            });

            assert.match(card, /definitions 1\b/);

            assert.ok(
              card.includes(`Component function ${componentFile}:1`),
              card,
            );

            assert.ok(card.includes("function Component()"), card);
            assert.ok(card.includes("lib"), card);
          };

          verify(source);

          withStoredGraphs(
            directories.app!,
            graphs,
            verify,
          );
        },
      );
    });
  }
});
