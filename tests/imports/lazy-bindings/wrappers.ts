import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFactsMap } from "../../../src/code-index/fact-graph";
import { buildFileGraph } from "../../../src/code-index/file-graph";
import { createJavascriptPack } from "../../../src/code-index/lang";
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

describe("lazy component JSX wrappers", () => {
  for (const extension of ["js", "jsx", "tsx"]) {
    it(`preserves named export references returned by then (${extension})`, () => {
      withFixture(
        fixtureFiles({
          [`component.${extension}`]:
            "export function Component() { return null; }",
          [`app.${extension}`]: `import { lazy } from "react";
const Page = lazy(() => import("./component.${extension}").then(m => ({ default: m.Component })));
export function App() { return <Page />; }`,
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

          const facts = factsMap[`app.${extension}`]!.facts;

          assertLocalBinding(
            factsMap,
            `app.${extension}`,
            "Page",
          );

          const reference = facts.find(
            (fact) =>
              fact.role === "ref" &&
              fact.object === "m" &&
              fact.name === "Component",
          );

          assert.deepEqual(reference?.origin, {
            file: componentFile,
            symbol: component.symbol,
          });

          const graph = graphOf(
            root,
            fileMap,
            factsMap,
          );

          assertCallers(
            graph,
            componentFile,
            "Component",
            ["Page"],
          );

          withStoredGraphs(
            root,
            [graph],
            (stored) => {
              assertCallers(
                stored,
                componentFile,
                "Component",
                ["Page"],
              );
            },
          );
        },
      );
    });

    it(`ignores unrelated imports and lazy names and keeps JSX wrapper targets (${extension})`, () => {
      withFixture(
        fixtureFiles({
          [`unused.${extension}`]:
            "export default function Unused() { return null; }",
          [`used.${extension}`]:
            "export default function Used() { return null; }",
          [`content.${extension}`]:
            "export default function Content() { return null; }",
          [`ignored.${extension}`]:
            "export default function Ignored() { return null; }",
          [`app.${extension}`]: `import { lazy as reactLazy } from "react";
function lazy(load) { return () => null; }
function Layout() { return null; }
const Local = lazy(() => import("./unused.${extension}"));
const Dropped = reactLazy(() => {
  import("./unused.${extension}");
  return import("./used.${extension}");
});
const Wrapped = reactLazy(() => import("./content.${extension}").then(m => ({
  default: () => <Layout><m.default /></Layout>,
})));
const LayoutOnly = reactLazy(() => import("./ignored.${extension}").then(m => ({
  default: () => <Layout />,
})));
export function shadow(reactLazy) {
  const Shadow = reactLazy(() => import("./unused.${extension}"));
  return <Shadow />;
}
export function App() { return <><Local /><Dropped /><Wrapped /><LayoutOnly /></>; }`,
        }),
        (root) => {
          const { fileMap, context } = buildFileGraph(
            root,
            createJavascriptPack(root),
          );

          const factsMap = buildFactsMap(fileMap, { context });

          const graph = graphOf(
            root,
            fileMap,
            factsMap,
          );

          const unused = declaration(
            factsMap,
            `unused.${extension}`,
            "Unused",
          );

          const content = declaration(
            factsMap,
            `content.${extension}`,
            "Content",
          );

          const layout = declaration(
            factsMap,
            `app.${extension}`,
            "Layout",
          );

          const facts = factsMap[`app.${extension}`]!.facts;

          assert.equal(
            facts.some((fact) => fact.origin?.symbol === unused.symbol),
            false,
          );

          const contentSites = facts.filter(
            (fact) => fact.origin?.symbol === content.symbol,
          );

          assert.equal(contentSites.length, 1);

          assert.ok(
            contentSites.every(
              (fact) =>
                fact.role === "call" &&
                fact.object === "m" &&
                fact.name === "default" &&
                fact.line === 10,
            ),
          );

          assert.deepEqual(contentSites[0]!.origin, {
            file: `content.${extension}`,
            symbol: content.symbol,
          });

          const layoutSites = facts.filter(
            (fact) => fact.role === "call" && fact.name === "Layout",
          );

          assert.equal(layoutSites.length, 2);

          for (const site of layoutSites) {
            assert.deepEqual(site.origin, {
              file: `app.${extension}`,
              symbol: layout.symbol,
            });
          }

          for (const name of ["Wrapped", "LayoutOnly"]) {
            assertLocalBinding(
              factsMap,
              `app.${extension}`,
              name,
            );
          }

          const verify = (source: QuerySource) => {
            for (const [file, symbol] of [
              [`unused.${extension}`, "Unused"],
              [`ignored.${extension}`, "Ignored"],
            ]) {
              assert.equal(
                graphQuery(source, { file, symbol }).sites.some(
                  (site) => site.role === "call",
                ),
                false,
              );
            }

            const contentCalls = graphQuery(source, {
              file: `content.${extension}`,
              symbol: "Content",
            }).sites.filter((site) => site.role === "call");

            const contentCall = contentCalls.find(
              (site) => site.name === "default",
            );

            assert.ok(contentCall);

            assert.deepEqual(contentCall.origin, {
              file: `content.${extension}`,
              symbol: content.symbol,
            });

            assertCallers(
              source,
              `app.${extension}`,
              "Layout",
              ["Layout"],
            );

            const layoutCalls = graphQuery(source, {
              file: `app.${extension}`,
              symbol: "Layout",
            }).sites.filter(
              (site) => site.role === "call" && site.name === "Layout",
            );

            assert.equal(layoutCalls.length, 2);

            for (const site of layoutCalls) {
              assert.deepEqual(site.origin, {
                file: `app.${extension}`,
                symbol: layout.symbol,
              });
            }

            assertCallers(
              source,
              `used.${extension}`,
              "Used",
              ["Dropped"],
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

    for (const [kind, value] of [
      ["arrow", "() => null"],
      ["function", "function () { return null; }"],
    ]) {
      for (const throughBarrel of [false, true]) {
        const route = throughBarrel ? "barrel" : "direct";

        it(`connects anonymous default ${kind} in a JSX wrapper (${extension}, ${route})`, () => {
          const contentFile = `content.${extension}`;
          const applicationFile = `app.${extension}`;

          const importFile = throughBarrel
            ? `barrel.${extension}`
            : contentFile;

          withFixture(
            fixtureFiles({
              [contentFile]: `const unrelated = [() => null];
export default ${value};`,
              [`barrel.${extension}`]: `export { default } from "./${contentFile}";`,
              [applicationFile]: `import { lazy } from "react";
const LocalObject = { default: () => null };
function Layout() { return null; }
const Page = lazy(() => import("./${importFile}").then(m => ({
  default: () => <Layout><m.default /></Layout>,
})));
export function App() { return <><Page /><LocalObject.default /></>; }`,
            }),
            (root) => {
              const { fileMap, context } = buildFileGraph(
                root,
                createJavascriptPack(root),
              );

              const factsMap = buildFactsMap(fileMap, { context });
              const contentFacts = factsMap[contentFile]!.facts;

              const target = contentFacts.find(
                (fact) =>
                  fact.role === "decl" &&
                  fact.declKind === "function" &&
                  fact.name === "anonymous" &&
                  fact.line === 2,
              );

              const unrelated = contentFacts.find(
                (fact) =>
                  fact.role === "decl" &&
                  fact.declKind === "function" &&
                  fact.name === "anonymous" &&
                  fact.line === 1,
              );

              assert.ok(target);
              assert.ok(unrelated);
              assert.notEqual(target.symbol, unrelated.symbol);

              const facts = factsMap[applicationFile]!.facts;

              const call = facts.find(
                (fact) =>
                  fact.role === "call" &&
                  fact.object === "m" &&
                  fact.name === "default",
              );

              const origin = { file: contentFile, symbol: target.symbol };

              assert.ok(call);
              assert.deepEqual(call.origin, origin);
              assert.equal(call.originResolution?.target, "declaration");

              const layout = declaration(
                factsMap,
                applicationFile,
                "Layout",
              );

              const layoutCall = facts.find(
                (fact) => fact.role === "call" && fact.name === "Layout",
              );

              assert.deepEqual(layoutCall?.origin, {
                file: applicationFile,
                symbol: layout.symbol,
              });

              const localDefault = facts.find(
                (fact) =>
                  fact.role === "decl" &&
                  fact.name === "default" &&
                  fact.line === 2,
              );

              const localCall = facts.find(
                (fact) =>
                  fact.role === "call" &&
                  fact.object === "LocalObject" &&
                  fact.name === "default",
              );

              assert.ok(localDefault);

              assert.deepEqual(localCall?.origin, {
                file: applicationFile,
                symbol: localDefault.symbol,
              });

              assertLocalBinding(
                factsMap,
                applicationFile,
                "Page",
              );

              const graph = graphOf(
                root,
                fileMap,
                factsMap,
              );

              const verify = (source: QuerySource) => {
                const calls = graphQuery(source, {
                  file: contentFile,
                  symbol: target.name,
                  line: target.line,
                }).sites.filter((site) => site.role === "call");

                const member = calls.find(
                  (site) =>
                    site.name === "default" &&
                    site.name_start === call.name_start,
                );

                assert.ok(member);
                assert.deepEqual(member.origin, origin);

                assertCallers(
                  source,
                  contentFile,
                  target.name,
                  ["default", "Page"],
                  undefined,
                  target.line,
                );

                assertCallers(
                  source,
                  applicationFile,
                  layout.name,
                  ["Layout", "Page"],
                );

                assert.equal(
                  graphQuery(source, {
                    file: contentFile,
                    symbol: unrelated.name,
                    line: unrelated.line,
                  }).sites.some((site) => site.role === "call"),
                  false,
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
    }
  }
});
