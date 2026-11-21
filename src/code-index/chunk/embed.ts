import type { FeatureExtractionPipeline } from "@huggingface/transformers";

export const EMBED_DIM = 768;
export const CHUNK_TEXT_LIMIT = 4096;

/** Префикс для фразы поиска (query), не для чанка. */
export const BGE_QUERY_PREFIX =
  "Represent this sentence for searching relevant passages: ";

/** Заготовка загрузчика модели из внутреннего контура. */
async function getExtractor(): Promise<FeatureExtractionPipeline | null> {
  return null;
}

export type EmbedOpts = { query?: boolean };

/** Вектор длины 768. Чанк — без префикса; запрос — с `BGE_QUERY_PREFIX`. */
export async function embed(text: string, opts?: EmbedOpts): Promise<number[]> {
  const input = opts?.query ? BGE_QUERY_PREFIX + text : text;
  const extractor = await getExtractor();

  if (extractor == null) {
    throw new Error("embed: model is not configured");
  }

  const output = await extractor(input, { pooling: "cls", normalize: true });
  const data = output.data;

  const vec = Array.from(
    data instanceof Float32Array || ArrayBuffer.isView(data)
      ? (data as ArrayLike<number>)
      : (data as number[]),
  );

  if (vec.length !== EMBED_DIM) {
    throw new Error(`embed: expected dim ${EMBED_DIM}, got ${vec.length}`);
  }

  return vec;
}
