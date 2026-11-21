/** Размерность модели и таблицы chunk_vec должна совпадать при чтении и записи. */
export const EMBEDDING_DIMENSIONS = 768;

export function embeddingBlob(vector: number[]): Buffer {
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `chunk embedding length ${vector.length}, expected ${EMBEDDING_DIMENSIONS}`,
    );
  }

  const floats = Float32Array.from(vector);

  return Buffer.from(
    floats.buffer,
    floats.byteOffset,
    floats.byteLength,
  );
}

export function embeddingFromBlob(raw: unknown): number[] | undefined {
  if (!Buffer.isBuffer(raw)) return undefined;

  if (
    raw.byteLength !==
    EMBEDDING_DIMENSIONS * Float32Array.BYTES_PER_ELEMENT
  ) {
    return undefined;
  }

  // Срез Buffer может начинаться со смещения, не выровненного для Float32Array.
  return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, index) =>
    raw.readFloatLE(index * Float32Array.BYTES_PER_ELEMENT),
  );
}
