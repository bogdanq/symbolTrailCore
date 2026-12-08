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

const DEFAULT_CARD_CHARS = 16_000;
const MEDIUM_BATCH_CARD_CHARS = 13_000;
const LARGE_BATCH_CARD_CHARS = 11_000;
const SMALL_BATCH_MAX_QUERIES = 3;
const MEDIUM_BATCH_MAX_QUERIES = 6;
const BATCH_HEADER_CHARS = 16;

type CardSelection = Record<string, unknown> & { more?: string };

type CardBuilder<Query extends CardSelection> = (
  graph: QuerySource,
  name: string,
  args: Query,
) => string | Promise<string>;

async function runPage<Query extends CardSelection>(
  graph: QuerySource,
  name: string,
  args: Query,
  maxChars: number,
  build: CardBuilder<Query>,
  history?: SourceHistory,
): Promise<string> {
  try {
    const cursor = readDeliveryCursor(args.more);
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
export function runCardRuntime<Query extends CardSelection>(
  graph: QuerySource,
  name: string,
  queries: readonly Query[],
  build: CardBuilder<Query>,
  session?: SourceDeliverySession,
): Promise<string> {
  let cardChars = DEFAULT_CARD_CHARS;

  if (queries.length > MEDIUM_BATCH_MAX_QUERIES)
    cardChars = LARGE_BATCH_CARD_CHARS;

  else if (queries.length > SMALL_BATCH_MAX_QUERIES)
    cardChars = MEDIUM_BATCH_CARD_CHARS;

  const maxChars = cardChars - BATCH_HEADER_CHARS;

  const run = (history?: SourceHistory) =>
    withCardSources(async () => {
      const blocks: string[] = [];

      for (const [index, query] of queries.entries()) {
        const text = await withIsolatedCardSources(() =>
          runPage(
            graph,
            name,
            query,
            maxChars,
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
