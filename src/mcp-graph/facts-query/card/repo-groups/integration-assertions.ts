import assert from "node:assert/strict";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { collectDelivery } from "../../../context-delivery-fixture.ts";
import type { QuerySource } from "../../../types.ts";
import type { CardCase } from "./integration-cases.ts";

export function assertUniqueRepositories(text: string, names: string[]): void {
  const lines = text
    .split("\n")
    .filter(
      (line) =>
        !/^(?:page|open|restart) /.test(line) &&
        !line.trimStart().startsWith("via "),
    );

  for (const repo of names) {
    const mentions = lines.filter(
      (line) =>
        line.trim() === repo ||
        new RegExp(`\\brepo ${repo}(?:\\s|$)`).test(line),
    );

    assert.ok(
      mentions.length <= 1,
      `${repo}: ${mentions.length} repository labels\n${text}`,
    );
  }
}

export async function read(
  graph: QuerySource,
  card: CardCase,
  more?: string,
): Promise<string> {
  return collectDelivery(
    graph,
    card.tool,
    { queries: [{ ...card.query, ...(more ? { more } : {}) }] },
  );
}

export async function assertCardVariants(
  maps: QuerySource,
  sql: QuerySource,
  names: string[],
  card: CardCase,
): Promise<void> {
  for (const more of card.tool === "review"
    ? [undefined]
    : [undefined, "all"]) {
    const text = await read(
      maps,
      card,
      more,
    );

    assert.match(text, card.content);
    assertUniqueRepositories(text, names);

    assert.equal(
      await read(
        sql,
        card,
        more,
      ),
      text,
      `${card.tool}: map/SQLite parity`,
    );

    const pages = text.split("\n").filter((line) => line.startsWith("page "));

    for (const page of pages) {
      const call = parseMcpCall(page.slice(5));

      assert.ok(!("error" in call), page);

      const tail = await collectDelivery(
        maps,
        call.tool,
        call.args,
      );

      assertUniqueRepositories(tail, names);

      assert.doesNotMatch(tail, /^(?:invalid-input|view-changed):/m);

      assert.equal(
        await collectDelivery(
          sql,
          call.tool,
          call.args,
        ),
        tail,
        `${card.tool}: continuation parity`,
      );
    }
  }

  const batchArgs = { queries: [card.query, card.query] };

  const batch = await collectDelivery(
    maps,
    card.tool,
    batchArgs,
  );

  const blocks = batch.split(/^\[\d+\]\n/gm).slice(1);

  assert.equal(
    blocks.length,
    2,
    batch,
  );

  for (const block of blocks) assertUniqueRepositories(block, names);

  assert.equal(
    await collectDelivery(
      sql,
      card.tool,
      batchArgs,
    ),
    batch,
    `${card.tool}: batch parity`,
  );
}
