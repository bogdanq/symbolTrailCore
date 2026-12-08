import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { buildFactsMap } from "../../../src/code-index/fact-graph";
import { buildFileGraph } from "../../../src/code-index/file-graph";
import {
  createJavascriptPack,
  parseModule,
} from "../../../src/code-index/lang";
import { contextCard } from "../../../src/mcp-graph/facts-query/card";
import { graphQuery } from "../../../src/mcp-graph/facts-query";
import type { QuerySource } from "../../../src/mcp-graph/types";
import { withFixture } from "../../../src/test/pipeline";
import {
  fixtureFiles,
  declaration,
  assertLocalBinding,
  assertCallers,
  withStoredGraphs,
  graphOf,
} from "./support.ts";

describe("lazy component default bindings", () => {
  for (const extension of ["js", "jsx", "tsx"]) {
    if (extension !== "tsx") {
      it(`preserves JavaScript comparisons alongside lazy bindings (${extension})`, () => {
        withFixture(
          fixtureFiles({
            [`component.${extension}`]:
              "export default function Component() { return null; }",
            [`app.${extension}`]: `import { lazy } from "react";
const Page = lazy(() => import("./component.${extension}"));
export function compare(left, limit, threshold) { return left < limit > (threshold); }
export function App() { return <Page />; }`,
          }),
          (root) => {
            const { fileMap, context } = buildFileGraph(
              root,
              createJavascriptPack(root),
            );

            const factsMap = buildFactsMap(fileMap, { context });
            const file = `app.${extension}`;
            const facts = factsMap[file]!.facts;

            const compare = declaration(
              factsMap,
              file,
              "compare",
            );

            const references = facts.filter(
              (fact) => fact.role === "ref" && fact.parent === compare.symbol,
            );

            assert.deepEqual(references.map((fact) => fact.name).sort(), [
              "left",
              "limit",
              "threshold",
            ]);

            assert.equal(
              facts.some(
                (fact) => fact.role === "call" && fact.name === "left",
              ),
              false,
            );

            const component = declaration(
              factsMap,
              `component.${extension}`,
              "Component",
            );

            assertLocalBinding(
              factsMap,
              file,
              "Page",
              { file: `component.${extension}`, symbol: component.symbol },
            );
          },
        );
      });
    }

    it(`connects default imports through React bindings and a barrel (${extension})`, () => {
      const application = `import React, { lazy as deferred } from "react";
import * as ReactNamespace from "react";
const AliasPage = deferred(() => import("./barrel.${extension}"));
const NamespacePage = ReactNamespace.lazy(() => import("./component.${extension}"));
const DefaultPage = React.lazy(() => import("./component.${extension}"));
export function App() { return <><AliasPage /><NamespacePage /><DefaultPage /></>; }`;

      withFixture(
        fixtureFiles({
          [`component.${extension}`]:
            "export default function Component() { return null; }",
          [`barrel.${extension}`]: `export { default } from "./component.${extension}";`,
          [`app.${extension}`]: application,
        }),
        (root) => {
          const { fileMap, context } = buildFileGraph(
            root,
            createJavascriptPack(root),
          );

          const factsMap = buildFactsMap(fileMap, { context });
          const componentFile = `component.${extension}`;

          const component = declaration(
            factsMap,
            componentFile,
            "Component",
          );

          const names = ["AliasPage", "NamespacePage", "DefaultPage"];

          for (const name of names) {
            assertLocalBinding(
              factsMap,
              `app.${extension}`,
              name,
              { file: componentFile, symbol: component.symbol },
            );
          }

          const references = factsMap[`app.${extension}`]!.facts.filter(
            (fact) =>
              fact.role === "ref" && fact.origin?.symbol === component.symbol,
          );

          assert.deepEqual(
            references.map((fact) => fact.line).sort(),
            [3, 4, 5],
          );

          for (const reference of references) {
            assert.equal(reference.origin?.file, componentFile);
            assert.equal(reference.originResolution?.target, "declaration");
          }

          const graph = graphOf(
            root,
            fileMap,
            factsMap,
          );

          assertCallers(
            graph,
            componentFile,
            "Component",
            names,
          );

          withStoredGraphs(
            root,
            [graph],
            (stored) => {
              assertCallers(
                stored,
                componentFile,
                "Component",
                names,
              );
            },
          );
        },
      );
    });

    it(`shows original lazy targets in App outgoing context alongside a static control (${extension})`, () => {
      withFixture(
        fixtureFiles({
          [`component.${extension}`]:
            "export default function OriginalPage() { return null; }",
          [`barrel.${extension}`]: `export { default } from "./component.${extension}";`,
          [`app.${extension}`]: `import { lazy } from "react";
import StaticPage from "./component.${extension}";
const DirectPage = lazy(() => import("./component.${extension}"));
const BarrelPage = lazy(() => import("./barrel.${extension}"));
export function App() { return <><StaticPage /><DirectPage /><BarrelPage /></>; }`,
        }),
        (root) => {
          const { fileMap, context } = buildFileGraph(
            root,
            createJavascriptPack(root),
          );

          const factsMap = buildFactsMap(fileMap, { context });
          const componentFile = `component.${extension}`;

          const original = declaration(
            factsMap,
            componentFile,
            "OriginalPage",
          );

          const origin = { file: componentFile, symbol: original.symbol };

          for (const name of ["DirectPage", "BarrelPage"]) {
            assertLocalBinding(
              factsMap,
              `app.${extension}`,
              name,
              origin,
            );
          }

          const graph = graphOf(
            root,
            fileMap,
            factsMap,
          );

          const verify = (source: QuerySource) => {
            const sites = graphQuery(source, {
              file: `app.${extension}`,
              symbol: "App",
              view: "depends",
              filter: "calls",
            }).sites;

            assert.deepEqual(sites.map((site) => site.name).sort(), [
              "BarrelPage",
              "DirectPage",
              "StaticPage",
            ]);

            for (const site of sites) assert.deepEqual(site.origin, origin);

            const card = contextCard(source, {
              direction: "outgoing",
              file: `app.${extension}`,
              symbol: "App",
            });

            assert.match(card, /^outgoing 3$/m);

            for (const call of ["BarrelPage", "DirectPage", "StaticPage"]) {
              assert.ok(
                card.includes(
                  `call ${call} · → OriginalPage ${componentFile}:1:`,
                ),
                card,
              );
            }

            assert.ok(card.includes(`[SOURCE] app.${extension}`), card);
          };

          verify(graph);

          withStoredGraphs(
            root,
            [graph],
            verify,
          );
        },
      );
    });

    it(`keeps mixed, reassigned and nested lazy results at their local bindings (${extension})`, () => {
      withFixture(
        fixtureFiles({
          [`component.${extension}`]:
            "export default function Component() { return null; }",
          [`other.${extension}`]:
            "export default function Other() { return null; }",
          [`app.${extension}`]: `import { lazy } from "react";
import Other from "./other.${extension}";
const flag = Math.random() > 0.5;
function choose(value) { return value; }
const Mixed = lazy(() => flag ? import("./component.${extension}") : Promise.resolve({ default: Other }));
let Mutated = lazy(() => import("./component.${extension}"));
Mutated = Other;
const Nested = choose(lazy(() => import("./component.${extension}")));
export function App() { return <><Mixed /><Mutated /><Nested /></>; }`,
        }),
        (root) => {
          const { fileMap, context } = buildFileGraph(
            root,
            createJavascriptPack(root),
          );

          const factsMap = buildFactsMap(fileMap, { context });

          for (const name of ["Mixed", "Mutated", "Nested"]) {
            assertLocalBinding(
              factsMap,
              `app.${extension}`,
              name,
            );
          }

          const applicationFile = `app.${extension}`;

          const application = fs.readFileSync(
            path.join(root, applicationFile),
            "utf8",
          );

          const parsed = parseModule(application, applicationFile);

          const descriptors = parsed.imports.flatMap((imported) =>
            imported.loaderResult ? [imported.loaderResult] : [],
          );

          assert.equal(descriptors.length, 3);

          assert.ok(
            descriptors.every((descriptor) => descriptor.bindingEnd == null),
          );
        },
      );
    });
  }
});
