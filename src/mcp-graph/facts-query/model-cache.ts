/** Политика моделей: ключ без `more`, публикация и общий бюджет кэша карточек. */
import { cardCache } from "../cache/card-cache.ts";
import { cacheWeight } from "../cache/weight.ts";
import type { QuerySource } from "../types.ts";

export const CARD_CACHE_TTL_MS = 2 * 60 * 1000;

const MODEL_WEIGHT_LIMIT = 32 * 1024 * 1024;

type SourceState = {
  id: number;
  version: string | undefined;
  generation: number;
  revision: number;
  builds: number;
};

const sources = new WeakMap<object, SourceState>();

type ModelEntry = {
  state: SourceState;
  generation: number;
  value: unknown;
};

/** Запись удерживает состояние владельца, но не сам граф или открытую базу. */
function sourceState(src: object): SourceState {
  const version = (src as QuerySource).meta?.version;
  let state = sources.get(src);

  if (!state) {
    state = {
      id: cardCache.ownerId(src),
      version,
      generation: 0,
      revision: 0,
      builds: 0,
    };

    sources.set(src, state);
  }

  else if (state.version !== version) {
    state.version = version;
    state.generation++;
    state.revision++;
  }

  return state;
}

const models = cardCache.namespace<ModelEntry>("models", {
  ttlMs: CARD_CACHE_TTL_MS,
  maxEntryBytes: MODEL_WEIGHT_LIMIT,
  weight: (key, entry) =>
    key.length * 2 + cacheWeight(entry.value, MODEL_WEIGHT_LIMIT),
  valid: (entry) => entry.state.generation === entry.generation,
  removed: (entry, reason) => {
    if (reason !== "replaced") entry.state.revision++;
  },
});

/** Истечение или вытеснение модели инвалидирует подготовленный из неё текст. */
export function cardModelRevision(src: object, now = Date.now()): number {
  const state = sourceState(src);

  cardCache.prune(now);

  return state.revision;
}

function cacheKey(src: QuerySource, tool: string, args: object): string {
  const raw = args as Record<string, unknown>;
  const body: Record<string, unknown> = {};

  for (const key of Object.keys(raw).sort()) {
    if (key === "more") continue;

    const value = raw[key];

    if (value !== undefined) body[key] = value;
  }

  const state = sourceState(src);

  return `${state.id}\0${state.generation}\0${tool}\0${JSON.stringify(body)}`;
}

function modelEntry<Value>(src: QuerySource, build: () => Value): ModelEntry {
  const state = sourceState(src);
  const generation = state.generation;
  const value = build();

  state.builds++;

  return { state, generation, value };
}

/** Сколько раз источник собрал модель после промаха общего кэша. */
export function cardBuildCount(src: object): number {
  return sourceState(src).builds;
}

/** Управляемое старение моделей одного источника для проверки продолжений. */
export function ageCardCache(src: object, at: number): void {
  models.age(`${cardCache.ownerId(src)}\0`, at);
}

export function cachedModel<Value>(
  src: QuerySource,
  tool: string,
  args: object,
  build: () => Value,
  now = Date.now(),
): Value {
  const entry = models.load(
    cacheKey(
      src,
      tool,
      args,
    ),
    () => modelEntry(src, build),
    now,
  );

  return entry.value as Value;
}

export async function cachedModelAsync<Value>(
  src: QuerySource,
  tool: string,
  args: object,
  build: () => Promise<Value>,
  now = Date.now(),
): Promise<Value> {
  const state = sourceState(src);
  const generation = state.generation;

  const entry = await models.loadAsync(
    cacheKey(
      src,
      tool,
      args,
    ),
    async () => {
      const value = await build();

      state.builds++;

      return { state, generation, value };
    },
    now,
  );

  return entry.value as Value;
}
