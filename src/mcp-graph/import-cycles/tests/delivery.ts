import assert from "node:assert/strict";
import { parseMcpCall } from "../../cli/parse-call.ts";
import { runCardTool } from "../../dispatch.ts";
import type { QuerySource } from "../../types.ts";

const RESPONSE_CHARS = 16_000;
const MAX_PAGES = 10_000;

export async function completeCycles(
  source: QuerySource,
  query: Record<string, unknown>,
): Promise<{ text: string; pages: number }> {
  let reply = await runCardTool(
    source,
    "cycles",
    { queries: [query] },
  );

  let text = "";
  let pages = 0;

  for (;;) {
    pages++;
    assert.ok(pages < MAX_PAGES);
    assert.ok(reply.length <= RESPONSE_CHARS, String(reply.length));

    if (!reply.startsWith("delivery · ")) {
      assert.equal(pages, 1);

      return { text: reply, pages };
    }

    const summary = reply.match(
      /^delivery · total (\d+) · start (\d+) · shown (\d+) · remaining (\d+)[^\n]*\n/,
    );

    assert.ok(summary, reply.slice(0, 200));

    const total = Number(summary[1]);
    const start = Number(summary[2]);
    const shown = Number(summary[3]);
    const remaining = Number(summary[4]);

    assert.equal(start, text.length);
    assert.ok(shown > 0);
    assert.equal(start + shown + remaining, total);
    text += reply.slice(summary[0].length, summary[0].length + shown);

    const footer = reply.slice(summary[0].length + shown).trim();

    if (!remaining) {
      assert.equal(footer, "");
      assert.equal(text.length, total);

      return { text, pages };
    }

    assert.ok(footer.startsWith("page "), footer);

    const request = parseMcpCall(footer.slice(5));

    assert.ok(!("error" in request), footer);

    reply = await runCardTool(
      source,
      request.tool,
      request.args,
    );
  }
}
