import assert from "node:assert/strict";
import { runCardTool, type ToolName } from "../../../dispatch.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { sourceRanges } from "../../../source-assertion-fixture.ts";
import { assertUniqueRepositories } from "./integration-assertions.ts";
import type { RuntimeFixture } from "./runtime-fixture.ts";

function mapRows(text: string, pattern: RegExp): string[] {
  let repo = text.split("\n")[0]?.match(/  repo (\S+)$/)?.[1] ?? "";
  const rows: string[] = [];

  for (const line of text.split("\n")) {
    if (/^(alpha|beta|gamma)$/.test(line)) repo = line;

    const match = pattern.exec(line.trim());

    if (match) rows.push(`${repo}:${match[1]}`);
  }

  return rows.sort();
}

/** Сверяет реальный транспорт с обеими публичными реализациями чтения. */
export async function assertRuntimeCard(
  fixture: RuntimeFixture,
  tool: ToolName,
  queries: Record<string, unknown>[],
): Promise<string> {
  const args = { queries };
  const result = await fixture.client.callTool({ name: tool, arguments: args });

  assert.notEqual(
    result.isError,
    true,
    JSON.stringify(result),
  );

  assert.ok(Array.isArray(result.content));
  assert.equal(result.content.length, 1);

  const block = result.content[0];

  assert.ok(block?.type === "text");

  const text = block.text;

  assert.ok(text.length <= 16_000, `${tool}: превышен бюджет ответа`);

  for (const graph of [fixture.maps, fixture.sql]) {
    assert.equal(
      text,
      await runCardTool(
        graph,
        tool,
        args,
      ),
      `${tool}: транспорт, карты и SQLite должны давать одинаковый текст`,
    );
  }

  const cli = fixture.cli(tool, args);

  assert.equal(cli.error, undefined);

  assert.equal(
    cli.status,
    0,
    cli.stderr,
  );

  assert.equal(cli.stdout.trimEnd(), text);

  const blocks =
    queries.length > 1 ? text.split(/^\[\d+\]\n/gm).slice(1) : [text];

  assert.equal(blocks.length, queries.length);

  for (const card of blocks) {
    assertUniqueRepositories(card, fixture.names);

    assert.doesNotMatch(
      card,
      /^(?:invalid-input|review-error|response-too-large):/m,
    );
  }

  return text;
}

/** Полный пакет вынуждает доставку частями; CLI продолжает токен нового MCP. */
export async function assertRuntimeDelivery(
  fixture: RuntimeFixture,
  query: Record<string, unknown>,
  expected: string,
): Promise<void> {
  const response = await fixture.client.callTool({
    name: "callers",
    arguments: { queries: Array.from({ length: 8 }, () => query) },
  });

  assert.notEqual(response.isError, true);
  assert.ok(Array.isArray(response.content));

  const block = response.content[0];

  assert.ok(block?.type === "text");
  assert.ok(block.text.length <= 16_000);

  const blocks = block.text.split(/^\[\d+\]\n/gm).slice(1);

  assert.equal(blocks.length, 8);

  for (const value of blocks) {
    assert.match(value, /^delivery · /);
    assert.equal(value.trimEnd(), blocks[0]!.trimEnd());
  }

  let text = blocks[0]!;
  let collected = "";

  while (text.startsWith("delivery · ")) {
    const newline = text.indexOf("\n");
    const summary = text.slice(0, newline);
    const counts = summary.match(/start (\d+) · shown (\d+) · remaining (\d+)/);

    assert.ok(counts, summary);
    assert.equal(Number(counts[1]), collected.length);
    assert.ok(Number(counts[2]) > 0);

    collected += text.slice(newline + 1, newline + 1 + Number(counts[2]));

    const tail = text.slice(newline + 1 + Number(counts[2])).trim();

    if (Number(counts[3]) === 0) {
      assert.equal(tail, "");

      break;
    }

    assert.ok(tail.startsWith("page "), tail);

    const call = parseMcpCall(tail.slice(5));

    assert.ok(!("error" in call), tail);

    const next = await fixture.client.callTool({
      name: call.tool,
      arguments: call.args,
    });

    assert.notEqual(next.isError, true);
    assert.ok(Array.isArray(next.content));

    const content = next.content[0];

    assert.ok(content?.type === "text");
    text = content.text;

    const cli = fixture.cli(call.tool, call.args);

    assert.equal(cli.error, undefined);

    assert.equal(
      cli.status,
      0,
      cli.stderr,
    );

    assert.equal(cli.stdout.trimEnd(), text);
  }

  assert.equal(collected, expected);
}

/** Числа выведены из исходников трёх репозиториев, а не из ответа карточки. */
export function assertFixtureCounts(
  tool: ToolName,
  text: string,
  query: Record<string, unknown>,
): void {
  if (tool === "callers" || (tool === "find" && !query.raw)) {
    assert.match(
      text,
      /^fanIn 9 · fanOut 0 · testCall 3 · fragilityCallers 6$/m,
    );

    assert.match(text, /^callers 21 · 9 files$/m);

    assert.match(
      text,
      /^selection · total 21 · start 0 · shown 21 · remaining 0 · complete$/m,
    );
  }

  if (tool === "find" && query.raw) {
    assert.match(text, /^points 3 · 3 files$/m);
    assert.equal((text.match(/decl host/g) ?? []).length, 3);
  }

  if (tool === "dead") {
    assert.match(text, /^dead prod 11 · test 0$/m);
    assert.equal((text.match(/\bdecl host\b/g) ?? []).length, 3);
    assert.equal((text.match(/\bunused\b/g) ?? []).length, 6);
  }

  if (tool === "shape") {
    assert.match(text, /^target  9 calls · 6 files$/m);
    assert.equal((text.match(/^  target\(\)  3$/gm) ?? []).length, 3);
    assert.equal((text.match(/^    src\/host\.[jt]s  2$/gm) ?? []).length, 3);
  }

  if (tool === "callees") {
    assert.match(text, /^calls 3$/m);
    assert.match(text, /^definitions 2 · new 2 · prior 0 \(page targets\)$/m);
    assert.match(text, /^  local function src\/local\.[jt]s:1$/m);
    assert.match(text, /^    target function src\/target\.[jt]s:1$/m);
    assert.doesNotMatch(text, /^gamma$/m);

    const foreign = text.split("\nalpha\n")[1];

    assert.ok(foreign, text);

    const via = foreign
      .split("\n")
      .find((line) => line.trimStart().startsWith("via target "));

    assert.ok(via, foreign);

    const addresses = via.trim().slice("via ".length).split(", ");

    assert.deepEqual(
      addresses.map((address) => address.match(/src\/host\.[jt]s:(\d+)/)?.[1]),
      ["4", "5"],
    );

    assert.deepEqual(
      addresses.map((address) => address.match(/\brepo (\S+)/)?.[1]),
      ["beta", "beta"],
    );
  }

  if (tool === "map") {
    const repos = query.repo ? 1 : 3;

    assert.match(
      text,
      new RegExp(
        `^selection "hotspot" · total ${repos} · start 0 · shown ${repos} · remaining 0 · complete$`,
        "m",
      ),
    );

    assert.equal((text.match(/^\s*hotspot 1 of 1$/gm) ?? []).length, repos);
    assert.doesNotMatch(text, /^\s*source /m);

    if (query.prefix === "src") {
      assert.deepEqual(mapRows(text, /^← src\s+(\d+)$/), ["beta:3", "gamma:3"]);
    }

    if (
      typeof query.prefix === "string" &&
      /^src\/target\.[jt]s$/.test(query.prefix)
    ) {
      assert.deepEqual(
        mapRows(text, /^target\s+src\/target\.[jt]s:1\s+fanIn (\d+)$/),
        ["alpha:6"],
      );

      assert.match(
        text,
        /^selection "doors" · total 1 · start 0 · shown 1 · remaining 0 · complete$/m,
      );

      const open = text.split("\n").find((line) => line.startsWith("open "));

      assert.ok(open, text);

      const call = parseMcpCall(open.slice("open ".length));

      assert.ok(!("error" in call), open);
      assert.equal(call.tool, "callers");

      assert.deepEqual(call.args, {
        queries: [{ file: query.prefix, symbol: "target", repo: "alpha" }],
      });
    }
  }

  if (tool === "cycles") {
    assert.match(text, /^cycles 6$/m);
    assert.equal((text.match(/→ src\/cycle-[ab]\.[jt]s/g) ?? []).length, 6);
    assert.doesNotMatch(text, /^page /m);
  }

  if (tool === "review") {
    assert.match(text, /^-export function target.*value \+ 1/m);
    assert.match(text, /^\+export function target.*value \+ 2/m);
    assert.equal((text.match(/^  uses target 1$/gm) ?? []).length, 2);

    const headers = text.match(/^  source src\/host\.[jt]s$/gm) ?? [];

    assert.equal(headers.length, 3);

    const file = headers[0]!.trim().slice("source ".length);

    assert.deepEqual(
      sourceRanges(
        text,
        file,
        "  ",
      ),
      Array.from({ length: 3 }, () => [
        `source ${file}:1-1`,
        `source ${file}:2-2`,
        `source ${file}:3-7`,
      ]).flat(),
    );
  }
}
