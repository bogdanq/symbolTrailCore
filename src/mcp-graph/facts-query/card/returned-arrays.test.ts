import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../../../code-index/fact-graph/index.ts";
import {
  callMcp,
  withMcpFixture,
} from "../../source-delivery/tests/mcp-fixture.ts";
import { indexSources, storedFacts } from "./returned-candidate-fixture.ts";

const file = "entry.ts";

const source = `function make() {
  const save = () => {};
  return [0, save] as const;
}
function create() {}
function remove() {}
function choose(flag: boolean) { return flag ? [create] : [remove]; }
export function use(flag: boolean) {
  const [, run] = make();
  run();
  const arr = make();
  arr[1]();
  const [send] = choose(flag);
  send();
}`;

function assertStored(facts: Fact[]) {
  const declarations = new Map(
    facts
      .filter((fact) => fact.role === "decl")
      .map((fact) => [fact.name, fact.symbol]),
  );

  const calls = new Map(
    facts
      .filter((fact) => fact.role === "call")
      .map((fact) => [fact.name, fact]),
  );

  function target(name: string) {
    const symbol = declarations.get(name);
    assert.ok(symbol, name);

    return { file, symbol };
  }

  assert.deepEqual(calls.get("run")?.binding, target("run"));
  assert.deepEqual(calls.get("run")?.origin, target("save"));
  assert.equal(calls.get("1")?.object, "arr");
  assert.deepEqual(calls.get("1")?.origin, target("save"));
  const send = calls.get("send");
  assert.ok(send);
  assert.deepEqual(send.binding, target("send"));
  assert.equal(send.origin, undefined);
  assert.equal(send.targetCandidates?.reason, "union");
  assert.equal(send.targetCandidates.complete, true);

  assert.deepEqual(
    send.targetCandidates.targets
      .map((item) => {
        assert.equal(item.kind, "indexed");

        return item.symbol;
      })
      .sort(),
    [target("create").symbol, target("remove").symbol].sort(),
  );
}

it(
  "preserves returned array positions and bindings through SQLite and stdio MCP",
  { timeout: 60_000 },
  () =>
    withMcpFixture(
      { [file]: source },
      async ({ database, repo, connect }) => {
        assertStored(
          storedFacts(
            database,
            repo,
            file,
          ),
        );

        const client = await connect();

        async function incoming(symbol: string) {
          const text = await callMcp(
            client,
            "context",
            { queries: [{ file, symbol, direction: "incoming" }] },
          );

          const [summary] = text.split("[SOURCE]", 1);
          assert.ok(summary, text);

          return summary;
        }

        const save = await incoming("save");
        assert.match(save, /incoming 3 files=1/);
        assert.match(save, /call run · binding run/);
        assert.match(save, /call arr\.1/);

        assert.match(
          await incoming("run"),
          /call run · via save .* · binding run/,
        );

        for (const name of ["create", "remove"]) {
          const card = await incoming(name);

          assert.match(
            card,
            /possible incoming 1\n.*call send · binding send .* · union/,
          );
        }
      },
      indexSources,
    ),
);
