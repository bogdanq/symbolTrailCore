import assert from "node:assert/strict";
import { it } from "node:test";
import {
  EMBEDDING_DIMENSIONS,
  embeddingBlob,
  embeddingFromBlob,
} from "./vector-codec";

it("декодирует невыровненный срез Buffer", () => {
  const vector = Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  vector[0] = 1.5;
  vector[vector.length - 1] = -2;
  const blob = embeddingBlob(vector);
  const storage = Buffer.alloc(blob.length + 1);
  blob.copy(storage, 1);

  assert.deepEqual(embeddingFromBlob(storage.subarray(1)), vector);
});

it("отличает отсутствующий или повреждённый blob от нулевого вектора", () => {
  for (const raw of [null, undefined, "blob", Buffer.alloc(4)]) {
    assert.equal(embeddingFromBlob(raw), undefined);
  }

  assert.throws(() => embeddingBlob([1]), /embedding length 1, expected 768/);
  const vector = Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  assert.deepEqual(embeddingFromBlob(embeddingBlob(vector)), vector);
});
