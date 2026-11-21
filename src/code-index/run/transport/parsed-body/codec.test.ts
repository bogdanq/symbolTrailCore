import assert from "node:assert/strict";
import { it } from "node:test";
import { serialize } from "node:v8";
import { deflateRawSync } from "node:zlib";
import type { SemanticJob } from "../../resolve/protocol.ts";
import { SEMANTIC_PAYLOAD_OVERHEAD_BYTES } from "../../resolve/payload-window.ts";
import {
  decodeParsedBody,
  encodeParsedBody,
  takeArchivedParsedBody,
} from "../parsed-body.ts";
import { consumePayloadSize } from "../payload-size-cache.ts";
import { semanticBytes } from "../semantic-bytes.ts";
import { packSemanticJob, unpackSemanticJob } from "../semantic-job.ts";

it("отклоняет неверную версию, строки словаря, scopes и оценки размера архива", () => {
  const valid = { version: 1, facts: { strings: [], rows: [] } };

  const invalid: unknown[] = [
    null,
    { ...valid, version: 2 },
    { ...valid, facts: { strings: [1], rows: [] } },
    { ...valid, facts: { strings: [], rows: [], decodedBytes: -1 } },
    { ...valid, scopesBytes: -1 },
    { ...valid, scopesBytes: BigInt(1) },
    { ...valid, scopes: { valueTypes: [0.5], bindings: [] } },
    { ...valid, scopes: { valueTypes: [], bindings: [{ name: "x" }] } },
  ];

  for (const value of invalid) {
    const bytes = deflateRawSync(serialize(value));

    assert.throws(() => decodeParsedBody(bytes), /Invalid archived parse body/);
  }

  const missingString = deflateRawSync(
    serialize({
      ...valid,
      facts: {
        strings: [],
        rows: [{ role: "ref", name: "x", symbol: 0, line: 1 }],
      },
    }),
  );

  assert.throws(
    () => decodeParsedBody(missingString),
    /Invalid packed fact string index/,
  );
});

it("передаёт ошибки повреждённого сжатия и сериализации вызывающему слою", () => {
  assert.throws(() => decodeParsedBody(Buffer.from([255, 255])));

  assert.throws(() =>
    decodeParsedBody(deflateRawSync(Buffer.from("invalid v8 archive"))),
  );
});

it("не регистрирует владение изолированным результатом распаковки", () => {
  const bytes = encodeParsedBody({ facts: [], scopes: undefined });
  const body = decodeParsedBody(bytes, false);
  assert.equal(takeArchivedParsedBody(body.facts), undefined);
  assert.deepEqual(body, { facts: [], scopes: undefined });
});

it("вычисляет размер тела без сохранённых оценок", () => {
  const bytes = encodeParsedBody(
    { facts: [], scopes: { bindings: [], valueTypes: [] } },
    false,
  );

  const body = decodeParsedBody(bytes);
  assert.equal(takeArchivedParsedBody(body.facts), bytes);
  assert.equal(consumePayloadSize(body.facts), semanticBytes(body.facts));
  assert.equal(consumePayloadSize(body.scopes), semanticBytes(body.scopes));
});

it("сбрасывает исходный архив при замене scopes перед отправкой задания", () => {
  const bytes = encodeParsedBody({
    facts: [],
    scopes: { bindings: [], valueTypes: [] },
  });

  const body = decodeParsedBody(bytes);
  assert.equal(takeArchivedParsedBody(body.facts), bytes);

  const job: SemanticJob = {
    seq: 0,
    name: "app",
    fileId: "entry.ts",
    facts: body.facts,
    scopes: { bindings: [], valueTypes: [3] },
    imports: new Map(),
    libs: [],
  };

  const budget = semanticBytes(job) + SEMANTIC_PAYLOAD_OVERHEAD_BYTES;
  const packed = packSemanticJob(job, budget);
  assert.notEqual(packed.packedBody, bytes);
  assert.deepEqual(unpackSemanticJob(packed), job);
  job.scopes = body.scopes;
  const repeated = packSemanticJob(job, budget);
  assert.notEqual(repeated.packedBody, bytes);
  assert.deepEqual(unpackSemanticJob(repeated), job);
});
