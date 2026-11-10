/** Очередь чтений карточки против одной опубликованной версии индекса. */
import { loadIndex } from "./load";
import { readPublication, withReadTransaction } from "../sqlite/store";
import type { LoadedIndex } from "./types";

const PUBLICATION_ATTEMPTS = 3;

type CardResult = string | { error: string };

let queue: Promise<unknown> = Promise.resolve();

export function readStableIndex(
  run: (index: LoadedIndex) => string | Promise<string>,
): Promise<CardResult> {
  const result = queue.then(() => readOnce(run));

  queue = result.then(
    () => undefined,
    () => undefined,
  );

  return result;
}

async function readOnce(
  run: (index: LoadedIndex) => string | Promise<string>,
): Promise<CardResult> {
  for (let attempt = 0; attempt < PUBLICATION_ATTEMPTS; attempt++) {
    const loaded = loadIndex();

    if ("error" in loaded) return loaded;

    if (!loaded.db) return { error: "Index database is not open" };

    const db = loaded.db;

    const value = await withReadTransaction(db, async () => {
      if (readPublication(db) !== loaded.meta.version) return null;

      return run(loaded);
    });

    if (value !== null) return value;
  }

  return { error: "Index changed while loading; restart query" };
}
