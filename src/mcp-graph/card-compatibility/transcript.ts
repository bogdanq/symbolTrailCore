/** Сохраняет исходные ответы целиком и обходит каждый page, не переходя по open. */
import assert from "node:assert/strict";
import { parseMcpCall } from "../cli/parse-call.ts";
import type { QuerySource } from "../types.ts";
import type { Request, Scenario } from "./scenarios.ts";

export type Runner = (
  graph: QuerySource,
  tool: string,
  args: Record<string, unknown>,
) => Promise<string>;

export type Exchange = Request & { response: string; parent?: number };
export type Transcript = { name: string; exchanges: Exchange[] };

export function pages(text: string): Request[] {
  return [...text.matchAll(/^\s*page ([^\n]+)$/gm)].map((match) => {
    const parsed = parseMcpCall(match[1]!);

    assert.ok(!("error" in parsed), match[0]);

    return parsed;
  });
}

export async function collect(
  graph: QuerySource,
  run: Runner,
  scenario: Scenario,
): Promise<Transcript> {
  const queue: (Request & { parent?: number })[] = [
    { tool: scenario.tool, args: scenario.args },
  ];

  const seen = new Set<string>();
  const exchanges: Exchange[] = [];

  for (let offset = 0; offset < queue.length; offset++) {
    assert.ok(offset < 100, `Too many continuation branches: ${scenario.name}`);

    const request = queue[offset]!;

    const response = await run(
      graph,
      request.tool,
      request.args,
    );

    exchanges.push({ ...request, response });

    for (const page of pages(response)) {
      const key = JSON.stringify(page);

      if (seen.has(key)) continue;

      seen.add(key);
      queue.push({ ...page, parent: offset });
    }
  }

  return { name: scenario.name, exchanges };
}
