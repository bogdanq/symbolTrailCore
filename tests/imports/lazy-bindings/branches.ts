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

describe("lazy component loader branches", () => {
  for (const extension of ["js", "jsx", "tsx"]) {
    it(`connects both conditional import branches to the same JSX binding (${extension})`, () => {
      withFixture(
        fixtureFiles({
          [`new.${extension}`]:
            "export default function NewPage() { return null; }",
          [`old.${extension}`]:
            "export default function OldPage() { return null; }",
          [`app.${extension}`]: `import { lazy } from "react";
const flag = Math.random() > 0.5;
const Page = lazy(() => flag ? import("./new.${extension}") : import("./old.${extension}"));
export function App() { return <Page />; }`,
        }),
        (root) => {
          const { fileMap, context } = buildFileGraph(
            root,
            createJavascriptPack(root),
          );

          const factsMap = buildFactsMap(fileMap, { context });

          const call = assertLocalBinding(
            factsMap,
            `app.${extension}`,
            "Page",
          );

          const graph = graphOf(
            root,
            fileMap,
            factsMap,
          );

          const verify = (source: QuerySource) => {
            for (const [file, name] of [
              [`new.${extension}`, "NewPage"],
              [`old.${extension}`, "OldPage"],
            ]) {
              assertCallers(
                source,
                file!,
                name!,
                ["Page"],
              );

              const sites = graphQuery(source, {
                file,
                symbol: name,
              }).sites.filter((site) => site.role === "call");

              assert.equal(sites.length, 1);
              assert.equal(sites[0]?.line, call.line);
              assert.deepEqual(sites[0]?.origin, call.origin);
            }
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

    it(`keeps same-line import candidates until factory proof resolves merged edges (${extension})`, () => {
      withFixture(
        fixtureFiles({
          [`new.${extension}`]: "export default () => null;",
          [`barrel.${extension}`]: `export { default } from "./new.${extension}"; export const Marker = 1;`,
          [`old.${extension}`]:
            "export default function OldPage() { return null; }",
          [`app.${extension}`]: `import { lazy } from "react";
import { Marker } from "./barrel.${extension}"; const flag = Boolean(Marker); const Page = lazy(() => flag ? import("./barrel.${extension}") : import("./old.${extension}"));
export function App() { return <Page />; }`,
        }),
        (root) => {
          const applicationFile = `app.${extension}`;

          const source = fs.readFileSync(
            path.join(root, applicationFile),
            "utf8",
          );

          const parsed = parseModule(source, applicationFile);

          const imports = parsed.imports.filter(
            (imported) => imported.loaderResult,
          );

          assert.deepEqual(imports.map((imported) => imported.source).sort(), [
            `./barrel.${extension}`,
            `./old.${extension}`,
          ]);

          for (const imported of imports) {
            const { start, end, name } = imported.loaderResult!;

            const reference = parsed.facts.find(
              (fact) =>
                fact.role === "ref" &&
                fact.name_start === start &&
                fact.name_end === end,
            );

            assert.ok(reference, "the parser emits the literal reference");

            assert.equal(
              source.slice(start, end),
              JSON.stringify(imported.source),
            );

            assert.equal(reference.name, source.slice(start, end));
            assert.equal(name, reference.name);
            assert.equal(reference.origin, undefined);
            assert.equal(reference.originResolution, undefined);
          }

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

          const positions = new Set(
            imports.map((imported) => imported.loaderResult!.start),
          );

          const candidates = deferred[applicationFile]!.facts.filter(
            (fact) =>
              fact.role === "ref" && positions.has(fact.name_start ?? -1),
          );

          assert.equal(candidates.length, 2);

          for (const candidate of candidates) {
            assert.equal(candidate.origin?.symbol, undefined);
            assert.notEqual(candidate.originResolution?.target, "declaration");
          }

          assert.equal(
            fileMap[`app.${extension}`]!.out.filter(
              (edge) => edge.to === `barrel.${extension}`,
            ).length,
            1,
          );

          const factsMap = buildFactsMap(fileMap, { context });
          const facts = factsMap[applicationFile]!.facts;

          for (const [file, name] of [
            [`new.${extension}`, "anonymous"],
            [`old.${extension}`, "OldPage"],
          ]) {
            const component = declaration(
              factsMap,
              file!,
              name!,
            );

            const references = facts.filter(
              (fact) =>
                fact.role === "ref" &&
                fact.origin?.file === file &&
                fact.origin.symbol === component.symbol,
            );

            assert.equal(references.length, 1);
            assert.equal(references[0]?.line, 2);

            assert.equal(
              references[0]?.originResolution?.target,
              "declaration",
            );
          }
        },
      );
    });

    it(`handles async conditional returns and rejects unrelated loader bindings (${extension})`, () => {
      const typeImports =
        extension === "tsx"
          ? `import type { lazy as typeLazy } from "react";
import { type lazy as typeSpecifier } from "react";
import type * as TypeReact from "react";
import type TypeDefault from "react";`
          : "";

      const typeDeclarations =
        extension === "tsx"
          ? `const TypePage = typeLazy(() => import("./new.${extension}"));
const SpecifierPage = typeSpecifier(() => import("./new.${extension}"));
const NamespacePage = TypeReact.lazy(() => import("./new.${extension}"));
const DefaultPage = TypeDefault.lazy(() => import("./new.${extension}"));`
          : "";

      const typeUsages =
        extension === "tsx"
          ? "<TypePage /><SpecifierPage /><NamespacePage /><DefaultPage />"
          : "";

      withFixture(
        fixtureFiles({
          [`new.${extension}`]:
            "export default function NewPage() { return null; }",
          [`old.${extension}`]:
            "export default function OldPage() { return null; }",
          [`named.${extension}`]: "export function Named() { return null; }",
          [`foreign.${extension}`]:
            "export function lazy(load) { return () => null; }",
          [`app.${extension}`]: `import { lazy } from "react";
import { lazy as otherLazy } from "./foreign.${extension}";
${typeImports}
const flag = Math.random() > 0.5;
const Page = lazy(async () => {
  if (flag) return await import("./new.${extension}");
  return import("./old.${extension}");
});
const Missing = lazy(() => import("./named.${extension}"));
const Other = otherLazy(() => import("./new.${extension}"));
${typeDeclarations}
export function App() { return <><Page /><Missing /><Other />${typeUsages}</>; }`,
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

          assertLocalBinding(
            factsMap,
            `app.${extension}`,
            "Page",
          );

          const verify = (source: QuerySource) => {
            for (const [file, symbol] of [
              [`new.${extension}`, "NewPage"],
              [`old.${extension}`, "OldPage"],
            ]) {
              assertCallers(
                source,
                file!,
                symbol!,
                ["Page"],
              );

              const calls = graphQuery(source, {
                file,
                symbol,
              }).sites.filter((site) => site.role === "call");

              assert.deepEqual(
                calls.map((call) => call.name),
                ["Page"],
              );
            }

            assert.equal(
              graphQuery(source, {
                file: `named.${extension}`,
                symbol: "Named",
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
});
