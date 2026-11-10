/** Консервативная совместимость текущих входов; завершённые вычисления здесь не кэшируются. */
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  indexDbRelative,
  openIndexRead,
  readPublication,
} from "../../../sqlite/store.ts";
import type { IndexRequest } from "./types.ts";
import type { SharedFiles } from "../../ts-runtime/shared-files.ts";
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
  const files = new InputFiles(true, options);

  return {
    fingerprint: await withoutCapturedSources(() =>
      fingerprintInputs(input, files),
    ),
    files,
  };
}

export async function requestInputFingerprint(
  input: IndexRequest,
): Promise<string> {
  return withoutCapturedSources(() =>
    fingerprintInputs(input, new InputFiles(false)),
  );
}

/** Общий финальный проход проверяет и исходный manifest, и реально использованные снимки. */
export async function validateIndexInputs(
  request: IndexRequest,
  baseline: IndexInputSnapshot,
  snapshots: Iterable<SharedFiles>,
) {
  const files = new InputFiles(false);

  const current = await withoutCapturedSources(() =>
    fingerprintInputs(request, files),
  );

  if (current !== baseline.fingerprint)
    throw new Error("Index inputs changed before publication");

  for (const snapshot of snapshots) {
    for (const [alias, target] of snapshot.aliases) {
      if ((await files.getAsync(alias))?.path !== target)
        throw new Error(
          `Captured TS source alias changed before publication: ${alias}`,
        );
    }

    for (const [file, , , expected] of snapshot.files) {
      if ((await files.getAsync(file))?.hash !== expected)
        throw new Error(
          `Captured TS sources changed before publication: ${file}`,
        );
    }
  }

  await baseline.files.validateAgainst(files);

  return files.statistics;
}

function publicationBaseline(request: IndexRequest): string {
  const file = path.resolve(request.cwd, indexDbRelative(request.world));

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

export async function indexRequestFingerprint(
  input: IndexRequest,
): Promise<string> {
  const request = normalizeIndexRequest(input);

  return createHash("sha256")
    .update(await requestInputFingerprint(request))
    .update(JSON.stringify(publicationBaseline(request)))
    .digest("hex");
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
