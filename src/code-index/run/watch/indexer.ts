import { createOneShotIndexer } from "./indexer/one-shot.ts";
import { createPersistentIndexer } from "./indexer/persistent.ts";
import { createServiceIndexer } from "./indexer/service.ts";

/** Один дочерний индексатор с выбранным временем жизни TS API. */
export function createIndexer(
  options: {
    mode?: "service" | "isolated";
    settings?: { blame: boolean; vectors: boolean };
  } = {},
) {
  if (options.mode !== "isolated")
    return createServiceIndexer(options.settings);

  return process.env.FILEGRAPH_PERSISTENT_TS === "0"
    ? createOneShotIndexer()
    : createPersistentIndexer();
}
