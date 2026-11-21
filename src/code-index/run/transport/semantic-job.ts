/** Архив одного активного файла не удерживает вторую упакованную копию всего каталога. */
import type { SemanticJob, SemanticWireJob } from "../resolve/protocol.ts";
import {
  decodeParsedBody,
  encodeParsedBody,
  takePendingParsedBody,
} from "./parsed-body.ts";
import { semanticBytes } from "./semantic-bytes.ts";
import { forgetPayloadSize } from "./payload-size-cache.ts";

export function packSemanticJob(
  job: SemanticJob,
  maximumBytes: number,
): SemanticWireJob {
  const packedScopesPresent = Object.prototype.hasOwnProperty.call(
    job,
    "scopes",
  );

  const packedBody =
    takePendingParsedBody(job.facts, job.scopes) ??
    encodeParsedBody(
      {
        facts: job.facts,
        ...(packedScopesPresent ? { scopes: job.scopes } : {}),
      },
      false,
    );

  const { facts, scopes, ...metadata } = job;

  const packed: SemanticWireJob = {
    ...metadata,
    facts: [],
    packedBody,
    packedScopesPresent,
  };

  forgetPayloadSize(facts);
  forgetPayloadSize(scopes);

  // Бюджет ограничивает оценку входа, а не только число байтов сжатого архива.
  return semanticBytes(packed) <= maximumBytes ? packed : job;
}

export function unpackSemanticJob(job: SemanticWireJob): SemanticJob {
  if (!job.packedBody) return job;

  const { packedBody, packedScopesPresent, facts, scopes, ...metadata } = job;
  const body = decodeParsedBody(packedBody, false);
  forgetPayloadSize(body.facts);
  forgetPayloadSize(body.scopes);

  if (!packedScopesPresent) delete body.scopes;

  else if (!Object.prototype.hasOwnProperty.call(body, "scopes"))
    body.scopes = undefined;

  return { ...metadata, ...body };
}
