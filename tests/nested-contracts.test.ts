/** Вложенные члены типовых контрактов: точные цели, владельцы и переиндексация. */
import { it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { withFixture } from "../src/test/pipeline.ts";
import { buildFileGraph } from "../src/code-index/file-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import { buildFactsMap } from "../src/code-index/fact-graph/index.ts";
import { buildSnapshotWork } from "../src/code-index/run/snapshot/index.ts";
import { persistRoot } from "../src/code-index/run/pipeline/index.ts";
import {
  openIndex,
  readFactsMap,
  sqlFactsOfFile,
  writeRepo,
} from "../src/sqlite/store.ts";

for (const extension of ["js", "ts"]) {
  for (const kind of ["interface", "type"]) {
    it(`resolves nested ${kind} members without mixing owners (${extension})`, () => {
      const contracts = `export interface Input { value: string; }
export type Branch<T> = { reset(value: T): string; };
export ${kind} Client<T> ${kind === "type" ? "=" : ""} {
  inline: {
    deep: {
      /** Сброс по входному значению. */
      reset(value: T): string;
      reset(value: number): number;
      clear?(): void;
    };
  };
  sibling: { deep: { reset(value: T): number; }; };
  named: Branch<T>;
  reset(value: T): boolean;
}
export interface Child<T> extends Client<T> {}`;

      const annotation =
        extension === "ts"
          ? 'import type { Client, Child, Input } from "./contracts.ts";'
          : `/**
 * @param {import("./contracts.ts").Client<import("./contracts.ts").Input>} client
 * @param {import("./contracts.ts").Child<import("./contracts.ts").Input>} child
 * @param {import("./contracts.ts").Input} input
 * @param {{deep: {reset: () => string}}} unknown
 * @param {unknown} unresolved
 */`;

      const parameters =
        extension === "ts"
          ? "client: Client<Input>, child: Child<Input>, input: Input, unknown: { deep: { reset(): string } }, unresolved: unknown"
          : "client, child, input, unknown, unresolved";

      const entry = `export function reset() { return "unrelated"; }
${annotation}
export function run(${parameters}) {
  client.inline.deep.reset(input);
  client.inline.deep.reset(1);
  client.sibling.deep.reset(input);
  client.named.reset(input);
  client.reset(input);
  child.inline.deep.reset(input);
  client.inline.deep.clear?.();
  unknown.deep.reset();
  unresolved.deep.reset();
  return [client.inline.deep.reset, client.sibling.deep.reset];
}`;

      withFixture(
        {
          "contracts.ts": contracts,
          [`entry.${extension}`]: entry,
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const factsMap = buildFactsMap(fileMap);

          const declarations = factsMap["contracts.ts"]!.facts.filter(
            (fact) => fact.role === "decl",
          );

          const declaration = (name: string, owner?: string) => {
            const fact = declarations.find(
              (candidate) =>
                candidate.name === name && candidate.inClass === owner,
            );

            assert.ok(fact, `${owner ?? ""}.${name}`);

            return fact;
          };

          const client = declaration("Client");
          const inline = declaration("inline", "Client");
          const deep = declaration("deep", "Client.inline");

          const overloads = declarations.filter(
            (fact) =>
              fact.name === "reset" && fact.inClass === "Client.inline.deep",
          );

          assert.equal(overloads.length, 2);

          const first = overloads[0]!;
          const second = overloads[1]!;
          const sibling = declaration("sibling", "Client");
          const siblingDeep = declaration("deep", "Client.sibling");
          const siblingReset = declaration("reset", "Client.sibling.deep");
          const namedReset = declaration("reset", "Branch");
          const directReset = declaration("reset", "Client");
          const clear = declaration("clear", "Client.inline.deep");

          assert.equal(inline.parent, client.symbol);
          assert.equal(deep.parent, inline.symbol);
          assert.equal(first.parent, deep.symbol);
          assert.equal(second.parent, deep.symbol);
          assert.equal(sibling.parent, client.symbol);
          assert.equal(siblingDeep.parent, sibling.symbol);
          assert.equal(siblingReset.parent, siblingDeep.symbol);
          assert.equal(directReset.parent, client.symbol);
          assert.equal(clear.parent, deep.symbol);

          assert.equal(
            new Set(declarations.map((fact) => fact.symbol)).size,
            declarations.length,
          );

          assert.equal(first.declKind, "method");
          assert.equal(first.signature, "reset(value: T): string");

          assert.ok(
            contracts
              .slice(first.span_start, first.span_end)
              .includes("Сброс по входному значению"),
          );

          const uses = factsMap[`entry.${extension}`]!.facts;

          const calls = uses.filter((fact) => fact.role === "call");

          const expected = [
            first,
            second,
            siblingReset,
            namedReset,
            directReset,
            first,
            clear,
          ];

          assert.equal(calls.length, expected.length + 2);

          for (const [index, target] of expected.entries()) {
            assert.deepEqual(calls[index]!.origin, {
              file: "contracts.ts",
              symbol: target.symbol,
            });

            assert.equal(calls[index]!.originResolution?.target, "contract");
          }

          const inlineCall = calls[calls.length - 2];
          const unresolvedCall = calls[calls.length - 1];
          assert.ok(inlineCall && unresolvedCall);

          if (extension === "ts") {
            const inlineReset = uses.find(
              (fact) => fact.declKind === "method" && fact.name === "reset",
            );

            assert.ok(inlineReset);

            assert.deepEqual(inlineCall.origin, {
              file: "entry.ts",
              symbol: inlineReset.symbol,
            });

            assert.equal(inlineCall.originResolution?.target, "contract");
          }

          else {
            // Inline-тип внутри JSDoc не создаёт декларацию TypeScript в синтаксисе JS.
            assert.equal(inlineCall.origin, undefined);
          }

          assert.equal(unresolvedCall.origin, undefined);
          assert.equal(unresolvedCall.lib, undefined);

          const references = uses.filter(
            (fact) => fact.role === "ref" && fact.name === "reset",
          );

          assert.deepEqual(
            references.map((fact) => fact.origin),
            [
              { file: "contracts.ts", symbol: first.symbol },
              { file: "contracts.ts", symbol: siblingReset.symbol },
            ],
          );

          assert.ok(
            references.every(
              (fact) => fact.originResolution?.target === "contract",
            ),
          );

          const db = openIndex(path.join(root, "index.sqlite"));

          try {
            writeRepo(
              db,
              "app",
              {
                fileMap,
                factsMap,
                gitMap: {
                  commits: {},
                  blame: {},
                  decl_lines: {},
                  sha_points: {},
                },
                issueMap: { issues: {}, commit_issue: {} },
                chunkMap: { chunks: [] },
              },
              { root, at: "t" },
            );

            assert.deepEqual(readFactsMap(db, "app"), factsMap);

            for (const file of Object.keys(factsMap)) {
              assert.deepEqual(
                sqlFactsOfFile({ db, repo: "app" }, file),
                factsMap[file]!.facts,
              );
            }
          }

          finally {
            db.close();
          }
        },
      );
    });
  }

  it(`refreshes nested contracts for an unchanged consumer (${extension})`, async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nested-contracts-"));
    const dbPath = path.join(root, "index.sqlite");
    const db = openIndex(dbPath);

    const contract = `export interface Client {
  inline: { deep: { reset(): string; }; };
}`;

    const entry =
      extension === "ts"
        ? 'import type { Client } from "./contracts.ts";\nexport function run(client: Client) { return client.inline.deep.reset(); }'
        : '/** @param {import("./contracts.ts").Client} client */\nexport function run(client) { return client.inline.deep.reset(); }';

    try {
      fs.writeFileSync(path.join(root, "contracts.ts"), contract);
      fs.writeFileSync(path.join(root, `entry.${extension}`), entry);

      for (const renamed of [false, true]) {
        if (renamed) {
          fs.writeFileSync(
            path.join(root, "contracts.ts"),
            contract.replace("reset", "clear"),
          );
        }

        const work = await buildSnapshotWork({
          path: root,
          name: "app",
          dbPath,
        });

        await persistRoot(
          db,
          "app",
          root,
          work.fileMap,
          null,
          { path: root },
          undefined,
          work.factsMap,
          {
            git: work.git,
            quiet: work.quiet,
            plan: work.plan ?? undefined,
          },
        );

        const factsMap = readFactsMap(db, "app");

        const target = factsMap["contracts.ts"]!.facts.find(
          (fact) =>
            fact.role === "decl" && fact.name === (renamed ? "clear" : "reset"),
        );

        const call = factsMap[`entry.${extension}`]!.facts.find(
          (fact) => fact.role === "call" && fact.name === "reset",
        );

        assert.ok(target);
        assert.ok(call);

        if (renamed) {
          assert.equal(call.origin, undefined);

          assert.equal(
            factsMap["contracts.ts"]!.facts.some(
              (fact) => fact.role === "decl" && fact.name === "reset",
            ),
            false,
          );
        }

        else {
          assert.deepEqual(call.origin, {
            file: "contracts.ts",
            symbol: target.symbol,
          });

          assert.equal(call.originResolution?.target, "contract");
        }
      }
    }

    finally {
      db.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}
