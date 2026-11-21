/** Курсоры проверяются независимо от повторного исполнения ответов и режима кэша. */
import assert from "node:assert/strict";
import { z } from "zod";
import { parseMcpCall } from "../cli/parse-call.ts";
import { runCardTool } from "../dispatch.ts";
import type { LoadedIndex } from "../types.ts";
import { requestSchema } from "./baseline.ts";
import type { Request } from "./scenarios.ts";
import { pages, type Transcript } from "./transcript.ts";

export const CURSOR_PREFIX = {
  address: "page:2.",
  content: "page:3.",
} as const;

const queriesSchema = z.array(z.record(z.string(), z.unknown()));

export function hasCursor(request: Request, prefix: string): boolean {
  return queriesSchema
    .parse(request.args.queries)
    .some(
      (query) =>
        typeof query.more === "string" && query.more.startsWith(prefix),
    );
}

function requestKey(request: Request): string {
  return JSON.stringify(requestSchema.parse(request));
}

export function assertAddressCursors(
  previous: Transcript,
  updated: Transcript,
  backend: string,
): void {
  const positions = (transcript: Transcript) =>
    new Set(
      transcript.exchanges.flatMap((exchange) =>
        queriesSchema.parse(exchange.args.queries).flatMap((query) => {
          if (typeof query.more !== "string") return [];

          const parts = query.more.split(".");

          return parts[0] === "page:2"
            ? [
                JSON.stringify([
                  exchange.tool,
                  Object.fromEntries(
                    Object.entries(query).filter(([key]) => key !== "more"),
                  ),
                  ...parts.slice(2, 4),
                ]),
              ]
            : [];
        }),
      ),
    );

  const requests = positions(updated);

  for (const exchange of previous.exchanges) {
    if (!hasCursor(exchange, CURSOR_PREFIX.address)) continue;

    for (const position of positions({ ...previous, exchanges: [exchange] })) {
      assert.ok(
        requests.has(position),
        `${backend}/${previous.name}: address selection must retain its selectors, scope and offset`,
      );
    }
  }
}

export function assertFrozenBranches(transcript: Transcript): void {
  const requested = new Set(transcript.exchanges.slice(1).map(requestKey));

  for (const [step, exchange] of transcript.exchanges.entries()) {
    for (const page of pages(exchange.response)) {
      assert.ok(
        requested.has(requestKey(page)),
        `Unrecorded page branch: ${transcript.name}`,
      );
    }

    if (exchange.parent === undefined) continue;

    assert.ok(exchange.parent < step, `${transcript.name}: invalid parent`);

    const parent = transcript.exchanges[exchange.parent];

    assert.ok(parent, `${transcript.name}: missing parent exchange`);

    const branches = new Set(pages(parent.response).map(requestKey));

    assert.ok(branches.has(requestKey(exchange)));
  }
}

export async function assertContentRestart(
  index: LoadedIndex,
  transcript: Transcript,
  prefix: string = CURSOR_PREFIX.content,
): Promise<void> {
  const previous = transcript.exchanges.find((exchange) =>
    hasCursor(exchange, prefix),
  );

  if (!previous) return;

  const text = await runCardTool(
    index,
    previous.tool,
    previous.args,
  );

  const [reason, restart] = text.split("\n");

  assert.equal(
    reason,
    "view-changed: restart query; do not merge pages",
    transcript.name,
  );

  assert.ok(restart?.startsWith("restart "), text);

  const selectors = queriesSchema
    .parse(previous.args.queries)
    .map(({ more, ...query }) => query);

  assert.deepEqual(
    parseMcpCall(restart.slice("restart ".length)),
    { tool: previous.tool, args: { queries: selectors } },
    transcript.name,
  );
}
