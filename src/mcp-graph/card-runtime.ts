/** Общий исполнитель запросов, адресных страниц и фрагментов доставки карточек. */
import type { QuerySource } from "./types.ts";
import type {
  SourceDeliverySession,
  SourceHistory,
} from "./source-delivery/session.ts";
import { contextualCard, restartCard } from "./answer-context.ts";
import {
  withCardSources,
  withIsolatedCardSources,
} from "./facts-query/card/shared/source.ts";
import {
  ContinuationError,
  validateContinuation,
} from "./facts-query/card/shared/continuation.ts";
import {
  deliverCachedCard,
  readDeliveryCursor,
} from "./facts-query/card/shared/delivery/index.ts";

const RESPONSE_CHARS = 16_000;
const BATCH_HEADER_CHARS = 16;

type CardBuilder = (
  graph: QuerySource,
  name: string,
  args: Record<string, unknown>,
) => string | Promise<string>;

async function runPage(
  graph: QuerySource,
  name: string,
  args: Record<string, unknown>,
  maxChars: number,
  build: CardBuilder,
  history?: SourceHistory,
): Promise<string> {
  try {
    const more = typeof args.more === "string" ? args.more : undefined;
    const cursor = readDeliveryCursor(more);
    const selection = cursor ? { ...args, more: cursor.more } : args;

    validateContinuation(
      graph,
      name,
      selection,
    );

    return await deliverCachedCard(
      graph,
      name,
      selection,
      maxChars,
      cursor,
      async () => {
        const tailLines = new Set<number>();

        const text = contextualCard(
          name,
          selection,
          await build(
            graph,
            name,
            selection,
          ),
          (line) => tailLines.add(line),
        );

        return { text, tailLines };
      },
      history,
    );
  }

  catch (error) {
    if (!(error instanceof ContinuationError)) throw error;

    return error.kind === "changed"
      ? restartCard(name, args)
      : `invalid-input: more: ${error.message}; restart the original query`;
  }
}

/** Чтения разделяются пакетом, покрытие исходниками принадлежит одному query. */
export function runCardRuntime(
  graph: QuerySource,
  name: string,
  queries: readonly Record<string, unknown>[],
  build: CardBuilder,
  session?: SourceDeliverySession,
): Promise<string> {
  const run = (history?: SourceHistory) =>
    withCardSources(async () => {
      const blocks: string[] = [];

      for (const [index, query] of queries.entries()) {
        const text = await withIsolatedCardSources(() =>
          runPage(
            graph,
            name,
            query,
            Math.floor(RESPONSE_CHARS / queries.length) - BATCH_HEADER_CHARS,
            build,
            history,
          ),
        );

        blocks.push(queries.length === 1 ? text : `[${index + 1}]\n${text}`);
      }

      return blocks.join("\n\n");
    });

  return session ? session.run(run) : run();
}
