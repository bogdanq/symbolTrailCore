import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../src/code-index/file-graph/index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import {
  buildFactsMap,
  type Fact,
} from "../src/code-index/fact-graph/index.ts";
import {
  openIndex,
  openIndexRead,
  readFactsMap,
  sqlFactsByOrigin,
  sqlUnusedDecls,
  writeRepo,
} from "../src/sqlite/store.ts";
import { graphFromMaps } from "../src/mcp-graph/load.ts";
import {
  contextCard,
  deadCard,
} from "../src/mcp-graph/facts-query/card/index.ts";
import {
  mapsOf,
  sqlIndex,
} from "../src/mcp-graph/facts-query/card/context/sql-fixture.ts";
import { withFixture } from "../src/test/pipeline.ts";

function declaration(facts: readonly Fact[], signature: string): Fact {
  const result = facts.find(
    (fact) => fact.role === "decl" && fact.signature === signature,
  );

  assert.ok(result, signature);

  return result;
}

function assertTarget(reference: Fact, target: Fact, file: string): void {
  assert.deepEqual(reference.origin, { file, symbol: target.symbol });

  assert.deepEqual(reference.originResolution, {
    source: "typescript",
    target: "declaration",
  });
}

for (const extension of ["js", "ts"]) {
  it(`сохраняет чтения геттеров в SQLite, context и dead (${extension})`, () => {
    const provider = `pool.${extension}`;
    const consumer = `worker.${extension}`;

    withFixture(
      {
        [provider]: `export class Pool {
  get dependencyReadCount() { return 1; }
  get statistics() { return { reused: 2 }; }
  get memoryStatistics() { return { bytes: 3 }; }
  get unused() { return 0; }
  snapshot() { return 4; }
}`,
        [consumer]: `import { Pool } from "./pool";
export class Worker {
  sessions = new Pool();
  respond() {
    return {
      dependencyReads: this.sessions.dependencyReadCount,
      sessions: this.sessions.statistics,
      ...this.sessions.memoryStatistics,
      control: this.sessions.snapshot(),
    };
  }
}
const direct = new Pool();
export const count = direct.dependencyReadCount;`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap);
        const definitions = factsMap[provider]!.facts;
        const references = factsMap[consumer]!.facts;

        const expected = [
          { name: "dependencyReadCount", uses: 2 },
          { name: "statistics", uses: 1 },
          { name: "memoryStatistics", uses: 1 },
        ];

        for (const { name, uses } of expected) {
          const target = declaration(definitions, `get ${name}()`);

          const reads = references.filter(
            (fact) => fact.role === "ref" && fact.name === name,
          );

          assert.equal(reads.length, uses);

          for (const read of reads) {
            assert.equal(read.access, "read");

            assertTarget(
              read,
              target,
              provider,
            );
          }
        }

        const control = references.find(
          (fact) => fact.role === "call" && fact.name === "snapshot",
        );

        assert.ok(control);

        assertTarget(
          control,
          declaration(definitions, "snapshot()"),
          provider,
        );

        const graph = graphFromMaps(
          fileMap,
          factsMap,
          { root },
        );

        const database = path.join(root, "index.sqlite");
        let db = openIndex(database);

        try {
          writeRepo(
            db,
            "app",
            mapsOf(graph),
            { root, at: "accessor-origins" },
          );

          db.close();
          db = openIndexRead(database);
          assert.deepEqual(readFactsMap(db, "app"), factsMap);

          const sql = sqlIndex(db, root);

          for (const { name, uses } of expected) {
            const target = declaration(definitions, `get ${name}()`);

            const stored = sqlFactsByOrigin(
              db,
              "app",
              target.symbol,
            );

            assert.equal(stored.length, uses);
            assert.ok(stored.every((site) => site.file === consumer));

            for (const source of [graph, sql]) {
              const card = contextCard(source, {
                direction: "incoming",
                file: provider,
                symbol: target.symbol,
              });

              assert.match(card, new RegExp(`incoming ${uses}\\b`));
              assert.ok(card.includes(consumer));
            }
          }

          const unused = sqlUnusedDecls(
            db,
            "app",
            [provider],
            false,
          );

          assert.deepEqual(
            unused.hits.map((hit) => hit.name),
            ["unused"],
          );

          const dead = deadCard(sql, { src: provider });

          assert.match(dead, /dead prod=1 test=0/);
          assert.match(dead, /unused no-usages/);
        }

        finally {
          db.close();
        }
      },
    );
  });

  for (const setterFirst of [false, true]) {
    it(`различает getter и setter одной пары (${extension}, setterFirst=${setterFirst})`, () => {
      const file = `entry.${extension}`;

      const pair = [
        "get value() { return 1; }",
        "set value(next) { void next; }",
      ];

      if (setterFirst) pair.reverse();

      withFixture(
        {
          [file]: `export class Box {
  ${pair.join("\n  ")}
  get readOnly() { return 2; }
  set writeOnly(next) { void next; }
}
const box = new Box();
box.value;
box.value = 3;
box.readOnly;
box.readOnly = 4;
box.writeOnly = 5;
box.writeOnly;`,
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const facts = buildFactsMap(fileMap)[file]!.facts;

          const reads = facts.filter((fact) => fact.role === "ref");

          for (const [name, access, signature] of [
            ["value", "read", "get value()"],
            ["value", "write", "set value(next)"],
            ["readOnly", "read", "get readOnly()"],
            ["writeOnly", "write", "set writeOnly(next)"],
          ] as const) {
            const reference = reads.find(
              (fact) => fact.name === name && fact.access === access,
            );

            assert.ok(reference, `${name} ${access}`);

            assertTarget(
              reference,
              declaration(facts, signature),
              file,
            );
          }

          for (const [name, access] of [
            ["readOnly", "write"],
            ["writeOnly", "read"],
          ]) {
            const reference = reads.find(
              (fact) => fact.name === name && fact.access === access,
            );

            assert.ok(reference);
            assert.equal(reference.origin, undefined);
          }
        },
      );
    });
  }

  for (const complete of [true, false]) {
    it(`сохраняет раздельных кандидатов чтения и записи для union аксессоров (${extension}, complete=${complete})`, () => {
      const file = `entry.${extension}`;
      const annotation = extension === "ts" ? ": Left | Right" : "";

      const documentation =
        extension === "js" ? "/** @param {Left | Right} receiver */" : "";

      withFixture(
        {
          [file]: `class Left {
  get value() { return 1; }
  ${complete ? "set value(next) { void next; }" : ""}
}
class Right {
  set value(next) { void next; }
  ${complete ? "get value() { return 2; }" : ""}
}
${documentation}
export function inspect(receiver${annotation}) {
  const result = receiver.value;
  receiver.value = 3;
  return result;
}`,
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const facts = buildFactsMap(fileMap)[file]!.facts;

          for (const access of ["read", "write"]) {
            const reference = facts.find(
              (fact) =>
                fact.role === "ref" &&
                fact.object === "receiver" &&
                fact.name === "value" &&
                fact.access === access,
            );

            const prefix = access === "read" ? "get " : "set ";

            const targets = facts.filter(
              (fact) =>
                fact.role === "decl" &&
                fact.name === "value" &&
                fact.signature?.startsWith(prefix),
            );

            assert.ok(reference);
            assert.equal(reference.origin, undefined);
            assert.ok(reference.targetCandidates);
            assert.equal(reference.targetCandidates?.reason, "union");
            assert.equal(reference.targetCandidates.complete, complete);

            assert.deepEqual(
              new Set(reference.targetCandidates.targets),
              new Set(
                targets.map((target) => ({
                  kind: "indexed",
                  file,
                  symbol: target.symbol,
                  target: "declaration",
                })),
              ),
            );
          }
        },
      );
    });
  }
}
