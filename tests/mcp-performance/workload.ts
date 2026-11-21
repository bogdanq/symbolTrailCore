import { runCardTool } from "../../src/mcp-graph/dispatch.ts";
import { cardBuildCount } from "../../src/mcp-graph/facts-query/model-cache.ts";
import { preparedCardCache } from "../../src/mcp-graph/facts-query/card/shared/delivery/prepared-cache.ts";
import {
  deliverCard,
  readDeliveryCursor,
} from "../../src/mcp-graph/facts-query/card/shared/delivery/index.ts";
import { graphFromMaps } from "../../src/mcp-graph/load.ts";
import type { QuerySource } from "../../src/mcp-graph/types.ts";
import type { ProfileCase } from "./config.ts";
import {
  PROFILE_FILE,
  publicSource,
  sourceBlock,
  sourceCode,
} from "./fixture.ts";

export type { ProfileCase } from "./config.ts";

export type ProfileWorkload = {
  sourceBytes: number;
  sourceChars: number;
  queries: Record<string, unknown>[];
  run(queries: readonly Record<string, unknown>[]): Promise<string[]>;
  close(): void;
  modelBuilds(): number;
  cacheStats(): { builds: number; hits: number; bytes: number };
};

const RESPONSE_CHARS = 16_000;
const BATCH_HEADER_CHARS = 16;
const EMPTY_TAILS = new Set<number>();

function splitBatch(text: string, count: number): string[] {
  if (count === 1) return [text];

  const blocks = text.split(/^\[\d+\]\n/gm).slice(1);

  if (blocks.length !== count)
    throw new Error(`Expected ${count} response blocks: ${text.slice(0, 300)}`);

  return blocks.map((block, index) =>
    index < count - 1 ? block.slice(0, -2) : block,
  );
}

export function createWorkload(spec: ProfileCase): ProfileWorkload {
  const code = sourceCode(spec);
  const fixture = spec.layer === "public" ? publicSource(code) : undefined;

  const source: QuerySource =
    fixture?.source ??
    graphFromMaps(
      {},
      {},
      { root: "/profile" },
    );

  const text = spec.layer === "delivery" ? sourceBlock(code) : "";

  return {
    sourceBytes: Buffer.byteLength(code),
    sourceChars: code.length,
    // В пакете повторяется одна и та же выборка одного файла.
    queries: Array.from({ length: spec.batchSize }, () => ({
      file: PROFILE_FILE,
      symbol: "foo",
    })),
    async run(queries) {
      if (queries.length < 1 || queries.length > 8)
        throw new Error("A measured request must contain 1–8 queries");

      if (spec.layer === "public") {
        const result = await runCardTool(
          source,
          "callees",
          { queries },
        );

        return splitBatch(result, queries.length);
      }

      const budget =
        Math.floor(RESPONSE_CHARS / queries.length) - BATCH_HEADER_CHARS;

      return queries.map((query) => {
        const cursor = readDeliveryCursor(
          typeof query.more === "string" ? query.more : undefined,
        );

        const selection = cursor ? { ...query, more: cursor.more } : query;

        return deliverCard(
          source,
          "callees",
          selection,
          text,
          budget,
          EMPTY_TAILS,
          cursor,
        );
      });
    },
    close() {
      fixture?.close();
    },
    modelBuilds() {
      return cardBuildCount(source);
    },
    cacheStats() {
      return preparedCardCache.stats();
    },
  };
}
