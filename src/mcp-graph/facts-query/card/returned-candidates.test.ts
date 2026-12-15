/** Альтернативы возвращённого метода проходят из исходника через SQLite в новый процесс MCP. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  callMcp,
  withMcpFixture,
} from "../../source-delivery/tests/mcp-fixture.ts";
import {
  indexSources,
  readStoredCalls,
  type StoredCall,
} from "./returned-candidate-fixture.ts";

type Context = (
  symbol: string,
  direction: "outgoing" | "incoming",
) => Promise<string>;

async function checkOutgoing(
  context: Context,
  file: string,
  { consumer, local, name, targets }: StoredCall,
) {
  const card = await context(consumer, "outgoing");

  const lines = card
    .split("\n")
    .filter((line) => line.endsWith(" · declaration"))
    .map((line) => line.trim());

  assert.equal(lines.length, targets.length);

  assert.ok(
    card.includes(`candidates ${targets.length} · union · complete`),
    card,
  );

  for (const target of targets) {
    assert.ok(
      lines.includes(`${target.name} ${file}:${target.line} · declaration`),
      card,
    );
  }

  if (!local) {
    assert.ok(
      card.includes(`call ${name} · possible targets ${targets.length}`),
      card,
    );

    return;
  }

  const usage = await context(local.symbol, "incoming");

  for (const text of [card, usage]) {
    assert.ok(
      text.includes(
        `call ${name} · binding ${local.name} ${file}:${local.line}:`,
      ),
      text,
    );

    assert.ok(text.includes(`possible targets ${targets.length}`), text);
  }
}

async function checkIncoming(context: Context, calls: StoredCall[]) {
  const incoming = new Map<string, StoredCall[]>();

  for (const call of calls) {
    for (const { symbol } of call.targets) {
      const callers = incoming.get(symbol) ?? [];
      callers.push(call);
      incoming.set(symbol, callers);
    }
  }

  for (const [symbol, callers] of incoming) {
    const card = await context(symbol, "incoming");
    const [confirmed, possible] = card.split(/^possible incoming /m);
    assert.ok(confirmed, card);
    assert.doesNotMatch(confirmed, /\bcall\b/);
    assert.ok(possible?.startsWith(`${callers.length}\n`), card);

    const occurrences = Array.from(
      possible.matchAll(
        /(\d+):\d+ call (\S+)(?: · binding (\S+) [^\n]+?)? · union/g,
      ),
      ([, line, name, binding]) => ({ line: Number(line), name, binding }),
    );

    assert.deepEqual(
      occurrences.sort((a, b) => a.line - b.line),
      callers.map(({ line, name, local }) => ({
        line,
        name,
        binding: local?.name,
      })),
    );
  }
}

for (const extension of ["js", "ts"]) {
  const file = `entry.${extension}`;
  const param = extension === "ts" ? "flag: number" : "flag";

  const code = `export function save() {}
export function remove() {}
export function archive() {}
function pair(${param}) {
  return flag ? { f1: save } : { f1: remove };
}
function triple(${param}) {
  switch (flag) {
    case 1: return { f1: save };
    case 2: return { f1: remove };
    default: return { f1: archive };
  }
}
export function two(${param}) {
  const res = pair(flag);
  res.f1();
}
export function three(${param}) {
  const res = triple(flag);
  res.f1();
}
export function boundPair(${param}) {
  const { f1 } = pair(flag);
  f1();
}
export function boundTriple(${param}) {
  const { f1: invoke } = triple(flag);
  invoke();
}
function createApi() {
  const save = () => {};
  return { submit: save };
}
export function exact() {
  const { submit: run } = createApi();
  run();
  run();
}`;

  it(
    `preserves returned method candidates through SQLite and stdio MCP (${extension})`,
    { timeout: 60_000 },
    () =>
      withMcpFixture(
        { [file]: code },
        async ({ database, repo, connect }) => {
          const { calls, save, run } = readStoredCalls(
            database,
            repo,
            file,
          );

          const client = await connect();

          async function context(
            symbol: string,
            direction: "outgoing" | "incoming",
          ) {
            const text = await callMcp(
              client,
              "context",
              { queries: [{ file, symbol, direction }] },
            );

            const [summary] = text.split("[SOURCE]", 1);
            assert.ok(summary?.trim(), text);

            return summary;
          }

          for (const call of calls) {
            await checkOutgoing(
              context,
              file,
              call,
            );
          }

          await checkIncoming(context, calls);

          const byFunction = await context(save.symbol, "incoming");
          const byVariable = await context(run.symbol, "incoming");

          assert.match(byFunction, /incoming 3 files=1/);
          assert.match(byFunction, /read save/);
          assert.match(byVariable, /incoming 2 files=1/);

          for (const card of [byFunction, byVariable]) {
            assert.match(card, /call run/);
            assert.ok(card.includes(`binding run ${file}:${run.line}:`), card);
          }
        },
        indexSources,
      ),
  );
}
