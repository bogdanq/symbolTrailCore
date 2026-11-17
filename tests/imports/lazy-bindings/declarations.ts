import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFactsMap } from "../../../src/code-index/fact-graph";
import { buildFileGraph } from "../../../src/code-index/file-graph";
import { createJavascriptPack } from "../../../src/code-index/lang";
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

describe("lazy component default declarations", () => {
  for (const extension of ["js", "jsx", "tsx"]) {
    it(`resolves anonymous default components without inventing their names (${extension})`, () => {
      withFixture(
        fixtureFiles({
          [`arrow.${extension}`]: "export default () => null;",
          [`arrow-barrel.${extension}`]: `export { default } from "./arrow.${extension}";`,
          [`function.${extension}`]:
            "export default function () { return null; }",
          [`app.${extension}`]: `import { lazy } from "react";
const ArrowPage = lazy(() => import("./arrow.${extension}"));
const BarrelPage = lazy(() => import("./arrow-barrel.${extension}"));
const FunctionPage = lazy(() => import("./function.${extension}"));
export function App() { return <><ArrowPage /><BarrelPage /><FunctionPage /></>; }`,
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

          for (const [file, name] of [
            [`arrow.${extension}`, "ArrowPage"],
            [`function.${extension}`, "FunctionPage"],
          ]) {
            const component = declaration(
              factsMap,
              file!,
              "anonymous",
            );

            assertLocalBinding(
              factsMap,
              `app.${extension}`,
              name!,
              { file: file!, symbol: component.symbol },
            );

            assert.ok(
              factsMap[`app.${extension}`]!.facts.some(
                (fact) =>
                  fact.role === "ref" &&
                  fact.origin?.file === file &&
                  fact.origin.symbol === component.symbol,
              ),
            );
          }

          const verify = (source: QuerySource) => {
            assertCallers(
              source,
              `arrow.${extension}`,
              "anonymous",
              ["ArrowPage", "BarrelPage"],
            );

            assertCallers(
              source,
              `function.${extension}`,
              "anonymous",
              ["FunctionPage"],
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

    it(`resolves declared and imported defaults after factory proof (${extension})`, () => {
      withFixture(
        fixtureFiles({
          [`component.${extension}`]:
            "const Component = () => null; export default Component;",
          [`forwarder.${extension}`]: `import Imported from "./component.${extension}"; export default Imported;`,
          [`app.${extension}`]: `import { lazy } from "react";
const Local = lazy(() => import("./component.${extension}"));
const Forwarded = lazy(() => import("./forwarder.${extension}"));
export function App() { return <><Local /><Forwarded /></>; }`,
        }),
        (root) => {
          const { fileMap, context } = buildFileGraph(
            root,
            createJavascriptPack(root),
          );

          const phases: string[] = [];

          const deferred = buildFactsMap(fileMap, {
            context,
            deferTypes: true,
            onTypes: (phase) => phases.push(phase),
          });

          assert.deepEqual(phases, []);

          const candidates = deferred[`app.${extension}`]!.facts.filter(
            (fact) => fact.role === "ref",
          );

          assert.equal(candidates.length, 2);

          for (const candidate of candidates) {
            assert.equal(candidate.origin?.symbol, undefined);
            assert.notEqual(candidate.originResolution?.target, "declaration");
          }

          const complete = buildFactsMap(fileMap, { context });
          const componentFile = `component.${extension}`;

          const component = declaration(
            complete,
            componentFile,
            "Component",
          );

          const references = complete[`app.${extension}`]!.facts.filter(
            (fact) =>
              fact.role === "ref" && fact.origin?.symbol === component.symbol,
          );

          assert.equal(references.length, 2);

          for (const reference of references) {
            assert.deepEqual(reference.origin, {
              file: componentFile,
              symbol: component.symbol,
            });

            assert.deepEqual(reference.originResolution, {
              source: "import",
              target: "declaration",
            });
          }

          const graph = graphOf(
            root,
            fileMap,
            complete,
          );

          for (const name of ["Local", "Forwarded"]) {
            assertLocalBinding(
              complete,
              `app.${extension}`,
              name,
              { file: componentFile, symbol: component.symbol },
            );
          }

          assertCallers(
            graph,
            componentFile,
            "Component",
            ["Local", "Forwarded"],
          );

          withStoredGraphs(
            root,
            [graph],
            (stored) => {
              assertCallers(
                stored,
                componentFile,
                "Component",
                ["Local", "Forwarded"],
              );
            },
          );
        },
      );
    });
  }
});
