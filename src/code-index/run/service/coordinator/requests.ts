import { createHash } from "node:crypto";
import { normalizeIndexRequest } from "../request-normalization.ts";
import { requestJobs } from "../request-jobs.ts";
import type { IndexRequest } from "../types.ts";
import type { CoordinatorOptions } from "./types.ts";
import type { InputCaptures } from "./capture.ts";

export async function prepareRequest(
  input: IndexRequest,
  options: CoordinatorOptions,
  captures: InputCaptures,
  assertOpen: () => void,
) {
  const request = normalizeIndexRequest(input);

  request.environment.FILEGRAPH_JOBS = String(
    requestJobs(request, options.budget),
  );

  const prepared = options.fingerprint
    ? {
        fingerprint: await options.fingerprint(request),
        inputs: undefined,
      }
    : await captures.capture(request, assertOpen);

  const key = createHash("sha256")
    .update(JSON.stringify(normalizeIndexRequest(request)))
    .update(prepared.fingerprint)
    .digest("hex");

  return { request, key, ...prepared };
}
