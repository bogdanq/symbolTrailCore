import type { Node } from "../../file-graph/types.ts";
import {
  encodeParsedFile,
  type EncodedParsedFile,
  type RepoWritePlan,
} from "../../../sqlite/store.ts";
import type { FileGraphContext } from "../../file-graph/context.ts";
import type { ParsedFile } from "../parse/parse-pool.ts";
import { emptyDraft } from "../../lang/index.ts";
import type { PersistOptions } from "./persist-types.ts";

/** Сжатый payload сохраняется до освобождения сырых фактов завершённой стадии. */
export function releasePreparedSyntax(
  fileMap: Record<string, Node>,
  plan: RepoWritePlan | null,
  options?: PersistOptions,
  context: FileGraphContext = {},
): Record<string, EncodedParsedFile> | undefined {
  if (!options?.releaseSyntax) return undefined;

  const syntax = context.parsed;
  const encodedSyntax: Record<string, EncodedParsedFile> = {};

  for (const id of plan?.files ?? Object.keys(fileMap)) {
    const parsed = syntax?.get(id);

    if (parsed?.contentHash) {
      encodedSyntax[id] = {
        contentHash: parsed.contentHash,
        payload: encodeParsedFile(parsed),
      };
    }
  }

  const metadata = new Map<string, ParsedFile>();

  for (const [id, row] of syntax ?? []) {
    metadata.set(id, {
      id,
      contentHash: row.contentHash,
      imports: [],
      draft: emptyDraft(),
      facts: [],
    });
  }

  context.parsed = metadata;
  options.releaseSyntax();

  return encodedSyntax;
}
