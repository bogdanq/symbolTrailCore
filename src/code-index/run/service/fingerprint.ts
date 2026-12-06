/** Консервативная совместимость текущих входов; завершённые вычисления здесь не кэшируются. */
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import {
  indexDbPath,
  openIndexRead,
  readPublication,
} from "../../../sqlite/store.ts";
import type { IndexRequest } from "./types.ts";
import { InputFiles, type InputCaptureOptions } from "./input-files.ts";
import { withoutCapturedSources } from "../input/captured-sources.ts";
import { fingerprintInputs } from "./fingerprint-inputs.ts";
import { normalizeIndexRequest } from "./request-normalization.ts";

export { normalizeIndexRequest } from "./request-normalization.ts";

export type IndexInputSnapshot = {
  fingerprint: string;
  files: InputFiles;
};

/** Этот снимок одновременно доказывает join и снабжает вычисление исходными байтами. */
export async function captureIndexInputs(
  input: IndexRequest,
  options?: InputCaptureOptions,
): Promise<IndexInputSnapshot> {
  const files = new InputFiles(options);

  return {
    fingerprint: await withoutCapturedSources(() =>
      fingerprintInputs(input, files),
    ),
    files,
  };
}

function publicationBaseline(request: IndexRequest): string {
  const file = indexDbPath(
    request.world,
    request.cwd,
    request.options.dataDir,
  );

  if (!fs.existsSync(file)) return "unpublished";

  const db = openIndexRead(file);

  try {
    return readPublication(db) ?? "unpublished";
  }

  catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("no such table: index_publication")
    ) {
      // Старую схему восстанавливает pipeline; неизвестное состояние не допускает join.
      return `unknown-publication:${randomUUID()}`;
    }

    throw error;
  }

  finally {
    db.close();
  }
}

export async function captureIndexRequest(
  input: IndexRequest,
  options?: InputCaptureOptions,
) {
  const request = normalizeIndexRequest(input);
  const inputs = await captureIndexInputs(request, options);

  const fingerprint = createHash("sha256")
    .update(inputs.fingerprint)
    .update(JSON.stringify(publicationBaseline(request)))
    .digest("hex");

  return { fingerprint, inputs };
}
