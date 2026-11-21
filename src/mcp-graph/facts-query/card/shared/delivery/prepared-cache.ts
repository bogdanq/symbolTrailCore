/** Хранение подготовленных карточек, проверка актуальности и учёт бюджета памяти. */
import { answerView } from "../../../../answer-context.ts";
import { cardCache } from "../../../../cache/card-cache.ts";
import { sourceFingerprint } from "../../../../snippet.ts";
import {
  sourceDependenciesCurrent,
  type SourceDependency,
} from "../../../../source-dependencies.ts";
import type { QuerySource } from "../../../../types.ts";
import { cardModelRevision } from "../../../model-cache.ts";
import { cardLimitsRevision } from "../limits.ts";
import { currentSourceFrame } from "../source/context.ts";
import type { PreparedCard } from "./prepared-card.ts";
import { cacheWeight } from "../../../../cache/weight.ts";
import {
  sourceSpansWeight,
  UTF16_CHAR_BYTES,
} from "../../../../source-delivery/weight.ts";

export type { PreparedCard } from "./prepared-card.ts";

const PREPARED_CACHE_BYTES = 32 * 1024 * 1024;
const PREPARED_CACHE_TTL_MS = 120_000;
const ENTRY_BYTES = 512;
const COMMAND_BYTES = 32;
const DEPENDENCY_BYTES = 64;

type Entry = {
  card: PreparedCard;
  dependencies: readonly SourceDependency[];
};

const entries = cardCache.namespace<Entry>("prepared-cards", {
  ttlMs: PREPARED_CACHE_TTL_MS,
  maxEntryBytes: PREPARED_CACHE_BYTES,
  weight: entryWeight,
  valid: (entry) =>
    sourceDependenciesCurrent(entry.dependencies, sourceFingerprint),
});

const counts = { builds: 0, bypasses: 0 };

function cacheKey(
  src: QuerySource,
  method: string,
  args: Record<string, unknown>,
): string | undefined {
  // Review дополнительно зависит от Git-состояния, поэтому пока пересобирается.
  // Без опубликованной версии карты могут измениться на том же объекте источника.
  if (method === "review" || !src.meta.version) return undefined;

  return JSON.stringify([
    cardCache.ownerId(src),
    answerView(
      src,
      method,
      args,
    ),
    args.more ?? null,
    cardLimitsRevision(src),
    cardModelRevision(src),
  ]);
}

function entryWeight(key: string, entry: Entry): number {
  const { card, dependencies } = entry;

  const textBytes =
    (key.length +
      card.text.length +
      card.content.text.length +
      card.sourceRevision.length) *
    UTF16_CHAR_BYTES;

  const dependencyBytes = dependencies.reduce(
    (total, { file, hash }) =>
      total +
      (file.length + (hash?.length ?? 0)) * UTF16_CHAR_BYTES +
      DEPENDENCY_BYTES,
    0,
  );

  return (
    ENTRY_BYTES +
    textBytes +
    dependencyBytes +
    card.content.positions.bytes +
    cacheWeight(card.sections, PREPARED_CACHE_BYTES) +
    cacheWeight(card.files, PREPARED_CACHE_BYTES) +
    sourceSpansWeight(card.sources) +
    card.content.commands.length * COMMAND_BYTES
  );
}

/** Счётчики доступны проверкам без изменения публичного MCP-формата. */
export const preparedCardCache = {
  async load(
    src: QuerySource,
    method: string,
    args: Record<string, unknown>,
    build: () => Promise<Entry>,
  ): Promise<PreparedCard> {
    const key = cacheKey(
      src,
      method,
      args,
    );

    const create = async () => {
      const entry = await build();

      counts.builds++;

      return entry;
    };

    if (key === undefined) {
      counts.bypasses++;

      return (await create()).card;
    }

    // Независимые кадры могут видеть разные версии файлов при той же публикации.
    const scope = currentSourceFrame()?.files ?? {};

    return (
      await entries.loadAsync(
        key,
        create,
        undefined,
        scope,
      )
    ).card;
  },

  clear(): void {
    entries.clear();
  },

  stats() {
    const stats = entries.stats();

    return {
      ...stats,
      builds: counts.builds,
      misses: stats.misses + counts.bypasses,
    };
  },
};
