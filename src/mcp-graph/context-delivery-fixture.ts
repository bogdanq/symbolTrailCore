/** Сборка логической карточки в тестах; адресные хвосты остаются частью результата. */
import assert from "node:assert/strict";
import { runCardTool } from "./dispatch.ts";
import { parseMcpCall } from "./cli/parse-call.ts";
import type { QuerySource } from "./types.ts";

async function collectBlock(
  graph: QuerySource,
  initial: string,
): Promise<string> {
  let text = initial;
  let result = "";
  let offset: number | undefined;

  while (text.startsWith("delivery · ")) {
    const newline = text.indexOf("\n");
    const summary = text.slice(0, newline);
    const match = summary.match(/start (\d+) · shown (\d+) · remaining (\d+)/);

    assert.ok(match, summary);

    const start = Number(match[1]);
    const shown = Number(match[2]);
    const remaining = Number(match[3]);

    assert.equal(start, offset ?? start);
    assert.ok(shown > 0);

    result += text.slice(newline + 1, newline + 1 + shown);
    offset = start + shown;

    const tail = text.slice(newline + 1 + shown).trim();

    if (!remaining) return result + (tail ? `\n${tail}` : "");

    assert.ok(tail.startsWith("page "), tail);

    const call = parseMcpCall(tail.slice(5));

    assert.ok(!("error" in call), tail);

    text = await runCardTool(
      graph,
      call.tool,
      call.args,
    );

    assert.ok(text.startsWith("delivery · "), text);
  }

  return text;
}

export function deliveryPart(text: string): string {
  const summary = text.match(
    /^delivery · .*?shown (\d+) · remaining \d+[^\n]*\n/,
  );

  return summary
    ? text.slice(summary[0].length, summary[0].length + Number(summary[1]))
    : text;
}

export async function collectDelivery(
  graph: QuerySource,
  tool: string,
  args: Record<string, unknown>,
): Promise<string> {
  const text = await runCardTool(
    graph,
    tool,
    args,
  );

  const queries = args.queries;

  if (!Array.isArray(queries) || queries.length < 2)
    return collectBlock(graph, text);

  const blocks = text.split(/^\[\d+\]\n/gm).slice(1);

  if (blocks.length !== queries.length) return text;

  const complete: string[] = [];

  for (const [index, block] of blocks.entries()) {
    const body = index < blocks.length - 1 ? block.replace(/\n\n$/, "") : block;

    complete.push(`[${index + 1}]\n${await collectBlock(graph, body)}`);
  }

  return complete.join("\n\n");
}
