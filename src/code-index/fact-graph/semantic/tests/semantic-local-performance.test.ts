import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { it } from "node:test";
import { SyntaxKind, type Node as TsNode } from "../../../ts-runtime/ast.ts";
import {
  Checker,
  API,
  NodeHandle,
  type Project,
  type Symbol,
} from "../../../ts-runtime/sync.ts";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import { libCards, packageName } from "../../libraries/cards.ts";

function forwardRead(
  read: typeof fs.readFileSync,
  file: fs.PathOrFileDescriptor,
  options?: fs.ObjectEncodingOptions | BufferEncoding | null,
) {
  if (options == null) return read(file, options);

  if (typeof options === "string") return read(file, options);

  return read(file, options);
}

for (const extension of ["js", "ts"]) {
  it(`resolves each selected declaration once per session (${extension})`, (test) => {
    const count = 24;

    const entry = `import { Worker } from "./contract";
const worker = new Worker();
${Array.from({ length: count }, () => "worker.work(1);").join("\n")}`;

    withFixture(
      {
        [`contract.${extension}`]: `export class Worker {
  work(value${extension === "ts" ? ": number" : ""}) { return value; }
}`,
        [`entry.${extension}`]: entry,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        const positions = new Set(
          [...entry.matchAll(/\.work\(/g)].map((match) => match.index + 1),
        );

        const single: (
          this: Checker,
          file: string,
          position: number,
        ) => Symbol | undefined = Checker.prototype.getSymbolAtPosition;

        const batch: (
          this: Checker,
          file: string,
          positions: readonly number[],
        ) => (Symbol | undefined)[] = Checker.prototype.getSymbolAtPosition;

        const nodeSingle: (this: Checker, node: TsNode) => Symbol | undefined =
          Checker.prototype.getSymbolAtLocation;

        const nodeBatch: (
          this: Checker,
          nodes: readonly TsNode[],
        ) => (Symbol | undefined)[] = Checker.prototype.getSymbolAtLocation;

        const resolve = NodeHandle.prototype.resolve;
        let declarations = 0;

        test.mock.method(
          Checker.prototype,
          "getSymbolAtLocation",
          function (this: Checker, requested: TsNode | TsNode[]) {
            const hidden = (node: TsNode): boolean => {
              const source = node.getSourceFile();

              return (
                source &&
                path.basename(source.fileName) === `entry.${extension}` &&
                positions.has(node.getStart(source))
              );
            };

            if (Array.isArray(requested)) {
              return nodeBatch
                .call(this, requested)
                .map((symbol, index) =>
                  hidden(requested[index]!) ? undefined : symbol,
                );
            }

            return hidden(requested)
              ? undefined
              : nodeSingle.call(this, requested);
          } as Checker["getSymbolAtLocation"],
        );

        test.mock.method(
          Checker.prototype,
          "getSymbolAtPosition",
          function (this: Checker, file: string, requested: number | number[]) {
            if (Array.isArray(requested)) {
              const symbols = batch.call(
                this,
                file,
                requested,
              );

              return path.basename(file) === `entry.${extension}`
                ? symbols.map((symbol, index) =>
                    positions.has(requested[index]!) ? undefined : symbol,
                  )
                : symbols;
            }

            return path.basename(file) === `entry.${extension}` &&
              positions.has(requested)
              ? undefined
              : single.call(
                  this,
                  file,
                  requested,
                );
          } as Checker["getSymbolAtPosition"],
        );

        test.mock.method(
          NodeHandle.prototype,
          "resolve",
          function (this: NodeHandle, project?: Project) {
            if (
              this.path.endsWith(`/contract.${extension}`) &&
              this.kind === SyntaxKind.MethodDeclaration
            ) {
              declarations += 1;
            }

            return resolve.call(this, project);
          },
        );

        const first = buildFactsMap(fileMap);

        const declaration = first[`contract.${extension}`]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "work",
        );

        const calls = first[`entry.${extension}`]!.facts.filter(
          (fact) => fact.role === "call" && fact.name === "work",
        );

        assert.ok(declaration);
        assert.equal(calls.length, count);
        assert.equal(declarations, 1);

        for (const call of calls) {
          assert.deepEqual(call.origin, {
            file: `contract.${extension}`,
            symbol: declaration.symbol,
          });

          assert.equal(call.originResolution?.source, "signature");
        }

        assert.deepEqual(buildFactsMap(fileMap), first);
        assert.equal(declarations, 2);
      },
    );
  });

  it(`reuses library headers and manifest reads while preserving overloads (${extension})`, (test) => {
    withFixture(
      {
        "node_modules/external/package.json":
          '{"name":"external","types":"index.d.ts"}',
        "node_modules/external/index.d.ts":
          'export { foo } from "./nested/first"; export { bar } from "./nested/second";',
        "node_modules/external/nested/first.d.ts": `export function foo(n: number): number;
export function foo(s: string): string;`,
        "node_modules/external/nested/second.d.ts":
          "export function bar(n: number): number;",
        [`entry.${extension}`]: `import { foo, bar } from "external";
${Array.from({ length: 8 }, () => 'foo(1); foo("x"); bar(2);').join("\n")}`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const readFile = fs.readFileSync;
        const resolve = NodeHandle.prototype.resolve;
        const observed = new WeakSet<TsNode>();
        let headers = 0;
        let manifests = 0;

        const updateSnapshot = API.prototype.updateSnapshot;

        test.mock.method(
          API.prototype,
          "updateSnapshot",
          function (this: API, ...args: Parameters<API["updateSnapshot"]>) {
            const semanticManifestReads = manifests;

            try {
              return updateSnapshot.apply(this, args);
            }

            finally {
              // Чтения конфигурации компилятором не относятся к кэшу метаданных origin.
              manifests = semanticManifestReads;
            }
          },
        );

        const readMock = test.mock.method(
          fs,
          "readFileSync",
          ((
            file: fs.PathOrFileDescriptor,
            options?: fs.ObjectEncodingOptions | BufferEncoding | null,
          ) => {
            if (
              typeof file === "string" &&
              file.endsWith("/node_modules/external/package.json")
            ) {
              manifests += 1;
            }

            return forwardRead(
              readFile,
              file,
              options,
            );
          }) as typeof fs.readFileSync,
        );

        syncBuiltinESMExports();

        test.mock.method(
          NodeHandle.prototype,
          "resolve",
          function (this: NodeHandle, project?: Project) {
            const node = resolve.call(this, project);

            if (
              node &&
              this.path.includes("/node_modules/external/nested/") &&
              this.kind === SyntaxKind.FunctionDeclaration &&
              !observed.has(node)
            ) {
              observed.add(node);
              const text = node.getText;

              test.mock.method(
                node,
                "getText",
                function (
                  this: TsNode,
                  ...args: Parameters<TsNode["getText"]>
                ) {
                  headers += 1;

                  return text.apply(this, args);
                },
              );
            }

            return node;
          },
        );

        try {
          const first = buildFactsMap(fileMap);
          const cards = libCards(first);

          assert.deepEqual(
            { headers, manifests },
            { headers: 3, manifests: 1 },
          );

          assert.deepEqual(
            new Set(
              cards
                .filter((card) => card.signature != null)
                .map((card) => card.signature),
            ),
            new Set([
              "export function foo(n: number): number",
              "export function foo(s: string): string",
              "export function bar(n: number): number",
            ]),
          );

          assert.equal(cards.length, 5);

          assert.deepEqual(
            cards
              .filter((card) => card.signature == null)
              .sort((left, right) => left.name.localeCompare(right.name)),
            [
              {
                pkg: "external",
                name: "bar",
                symbol: "nested/second.d.ts/bar().",
              },
              {
                pkg: "external",
                name: "foo",
                symbol: "nested/first.d.ts/foo().",
              },
            ],
          );

          const calls = first[`entry.${extension}`]!.facts.filter(
            (fact) => fact.role === "call",
          );

          assert.equal(calls.length, 24);

          for (const call of calls) {
            assert.equal(call.lib?.pkg, "external");
            assert.equal(call.lib?.name, call.name);
          }

          const second = buildFactsMap(fileMap);
          assert.deepEqual(second, first);
          assert.deepEqual(libCards(second), cards);

          assert.deepEqual(
            { headers, manifests },
            { headers: 6, manifests: 2 },
          );
        }

        finally {
          readMock.mock.restore();
          syncBuiltinESMExports();
        }
      },
    );
  });

  it(`retries a failed declaration without caching the error (${extension})`, (test) => {
    withFixture(
      {
        [`contract.${extension}`]:
          "export class Worker { work() { return 1; } }",
        [`entry.${extension}`]: `import { Worker } from "./contract";
const worker = new Worker();
worker.work(); worker.work(); worker.work();`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const resolve = NodeHandle.prototype.resolve;
        const warnings: string[] = [];
        let attempts = 0;

        test.mock.method(
          Checker.prototype,
          "getSymbolAtLocation",
          () => undefined,
        );

        test.mock.method(
          Checker.prototype,
          "getSymbolAtPosition",
          () => undefined,
        );

        test.mock.method(
          process,
          "emitWarning",
          (warning: string | Error) => {
            warnings.push(warning instanceof Error ? warning.message : warning);
          },
        );

        test.mock.method(
          NodeHandle.prototype,
          "resolve",
          function (this: NodeHandle, project?: Project) {
            if (
              this.path.endsWith(`/contract.${extension}`) &&
              this.kind === SyntaxKind.MethodDeclaration
            ) {
              attempts += 1;

              if (attempts === 1)
                throw new Error("fixture: declaration unavailable");
            }

            return resolve.call(this, project);
          },
        );

        const facts = buildFactsMap(fileMap);

        const declaration = facts[`contract.${extension}`]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "work",
        );

        const calls = facts[`entry.${extension}`]!.facts.filter(
          (fact) => fact.role === "call" && fact.name === "work",
        );

        assert.ok(declaration);
        assert.equal(calls.length, 3);
        assert.equal(calls[0]!.origin, undefined);

        for (const call of calls.slice(1)) {
          assert.deepEqual(call.origin, {
            file: `contract.${extension}`,
            symbol: declaration.symbol,
          });
        }

        assert.equal(attempts, 2);
        assert.equal(warnings.length, 1);
        assert.match(warnings[0]!, /fixture: declaration unavailable/);
      },
    );
  });
}

for (const failure of ["access", "syntax"]) {
  it(`retries manifest lookup after a ${failure} failure`, (test) => {
    withFixture(
      { "package.json": failure === "syntax" ? "{" : '{"name":"recovered"}' },
      (root) => {
        const manifest = path.join(root, "package.json");
        const file = path.join(root, "entry.d.ts");
        const directories = new Map<string, string | undefined>();
        const readFile = fs.readFileSync;
        let attempts = 0;

        const readMock = test.mock.method(
          fs,
          "readFileSync",
          ((
            target: fs.PathOrFileDescriptor,
            options?: fs.ObjectEncodingOptions | BufferEncoding | null,
          ) => {
            if (target === manifest) {
              attempts += 1;

              if (failure === "access" && attempts === 1) {
                throw Object.assign(new Error("fixture: access denied"), {
                  code: "EACCES",
                });
              }
            }

            return forwardRead(
              readFile,
              target,
              options,
            );
          }) as typeof fs.readFileSync,
        );

        syncBuiltinESMExports();

        try {
          assert.equal(packageName(file, directories), undefined);
          assert.equal(directories.has(root), false);
          fs.writeFileSync(manifest, '{"name":"recovered"}');
          assert.equal(packageName(file, directories), "recovered");
          assert.equal(packageName(file, directories), "recovered");
          assert.equal(attempts, 2);
        }

        finally {
          readMock.mock.restore();
          syncBuiltinESMExports();
        }
      },
    );
  });
}

it("keeps the package lookup depth bound when directory results are cached", () => {
  withFixture({ "package.json": '{"name":"bounded"}' }, (root) => {
    const directories = new Map<string, string | undefined>();

    const nested = Array.from({ length: 7 }, (_, index) => `level${index}`);

    assert.equal(
      packageName(
        path.join(
          root,
          ...nested,
          "entry.d.ts",
        ),
        directories,
      ),
      "bounded",
    );

    assert.equal(
      packageName(
        path.join(
          root,
          ...nested,
          "deeper",
          "entry.d.ts",
        ),
        directories,
      ),
      undefined,
    );
  });
});
