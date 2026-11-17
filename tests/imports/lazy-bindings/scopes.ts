import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFactsMap } from "../../../src/code-index/fact-graph";
import { buildFileGraph } from "../../../src/code-index/file-graph";
import {
  createJavascriptPack,
  parseModule,
} from "../../../src/code-index/lang";
import { graphQuery } from "../../../src/mcp-graph/facts-query";
import type { QuerySource } from "../../../src/mcp-graph/types";
import { withFixture } from "../../../src/test/pipeline";
import {
  fixtureFiles,
  declaration,
  assertLocalBinding,
  withStoredGraphs,
  graphOf,
} from "./support.ts";

describe("lazy component factory scopes", () => {
  for (const extension of ["js", "jsx", "tsx"]) {
    it(`keeps parameter defaults and static blocks separate from lazy shadows (${extension})`, () => {
      const literal = `"./component.${extension}"`;

      const application = `import { lazy } from "react";
export function mount(Page = lazy(() => import(${literal}))) { var lazy; return Page; }
class C { static { var lazy; } }
const Page = lazy(() => import(${literal}));
export function blocked() { const Hidden = lazy(() => import(${literal})); var lazy; return Hidden; }
export function App() { return <Page />; }`;

      const starts = [
        application.indexOf(literal),
        application.indexOf(literal, application.indexOf("const Page")),
      ];

      withFixture(
        fixtureFiles({
          [`component.${extension}`]:
            "export default function Component() { return null; }",
          [`app.${extension}`]: application,
        }),
        (root) => {
          const parsed = parseModule(application, `app.${extension}`);

          const references = parsed.imports.flatMap((imported) =>
            imported.loaderResult ? [imported.loaderResult] : [],
          );

          assert.deepEqual(
            references.map((reference) => reference.start),
            [...starts, application.lastIndexOf(literal)],
          );

          for (const reference of references) {
            assert.equal(reference.name, literal);
            assert.equal(reference.end, reference.start + literal.length);

            assert.ok(
              parsed.facts.some(
                (fact) =>
                  fact.role === "ref" &&
                  fact.name_start === reference.start &&
                  fact.name_end === reference.end,
              ),
            );
          }

          const { fileMap, context } = buildFileGraph(
            root,
            createJavascriptPack(root),
          );

          const deferred = buildFactsMap(fileMap, {
            context,
            deferTypes: true,
          });

          const shadowed = deferred[`app.${extension}`]!.facts.find(
            (fact) =>
              fact.role === "ref" &&
              fact.name_start === application.lastIndexOf(literal),
          );

          assert.ok(shadowed);
          assert.equal(shadowed.origin?.symbol, undefined);

          const factsMap = buildFactsMap(fileMap, { context });

          const component = declaration(
            factsMap,
            `component.${extension}`,
            "Component",
          );

          const resolved = factsMap[`app.${extension}`]!.facts.filter(
            (fact) =>
              fact.role === "ref" && fact.origin?.symbol === component.symbol,
          );

          assert.deepEqual(
            resolved.map((reference) => reference.name_start),
            starts,
          );
        },
      );
    });

    it(`distinguishes real lazy calls from catch and loop shadows at the same module (${extension})`, () => {
      const literal = `"./component.${extension}"`;

      const application = `import { lazy } from "react";
function loader(load) { return () => null; }
const RealPage = lazy(() => import(${literal}));
try { throw loader; } catch (lazy) {
  const CatchPage = lazy(() => import(${literal}));
  <CatchPage />;
}
for (const lazy of [loader]) {
  const LoopPage = lazy(() => import(${literal}));
  <LoopPage />;
}
try { throw { lazy: loader }; } catch ({ lazy }) {
  const CatchPatternPage = lazy(() => import(${literal}));
  <CatchPatternPage />;
}
for (const { lazy } of [{ lazy: loader }]) {
  const LoopPatternPage = lazy(() => import(${literal}));
  <LoopPatternPage />;
}
export function App() { return <RealPage />; }`;

      withFixture(
        fixtureFiles({
          [`component.${extension}`]:
            "export default function Component() { return null; }",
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

          assertLocalBinding(
            factsMap,
            `app.${extension}`,
            "RealPage",
            {
              file: componentFile,
              symbol: component.symbol,
            },
          );

          for (const name of [
            "CatchPage",
            "LoopPage",
            "CatchPatternPage",
            "LoopPatternPage",
          ]) {
            assertLocalBinding(
              factsMap,
              `app.${extension}`,
              name,
            );
          }

          const references = factsMap[`app.${extension}`]!.facts.filter(
            (fact) => fact.role === "ref" && fact.name === literal,
          );

          assert.equal(references.length, 5);

          const resolved = references.filter(
            (reference) => reference.origin?.symbol,
          );

          assert.equal(resolved.length, 1);
          assert.equal(resolved[0]?.name_start, application.indexOf(literal));
          assert.equal(resolved[0]?.origin?.symbol, component.symbol);

          const graph = graphOf(
            root,
            fileMap,
            factsMap,
          );

          const verify = (source: QuerySource) => {
            const calls = graphQuery(source, {
              file: componentFile,
              symbol: "Component",
            }).sites.filter((site) => site.role === "call");

            assert.deepEqual(
              calls.map((call) => call.name),
              ["RealPage"],
            );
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
  }
});
