/** Архив и готовые оценки передаются первому заданию один раз, до мутации фактов. */
import type { Fact } from "../../../fact-graph/model/types.ts";
import type { BindingScopes } from "../../../lang/javascript/binding-scopes.ts";
import { rememberPayloadSize } from "../payload-size-cache.ts";
import type { ParsedBody } from "./schema.ts";

type OwnedBodyArchive = {
  bytes: Uint8Array;
  scopes: BindingScopes | undefined;
  factsBytes?: number;
  scopesBytes?: number;
};

const archives = new WeakMap<Fact[], OwnedBodyArchive>();
const pendingJobs = new WeakMap<Fact[], OwnedBodyArchive>();

export function rememberParsedBody(
  body: ParsedBody,
  archive: Omit<OwnedBodyArchive, "scopes">,
): void {
  archives.set(body.facts, { ...archive, scopes: body.scopes });
}

export function takeArchivedParsedBody(facts: Fact[]): Uint8Array | undefined {
  const archive = archives.get(facts);
  archives.delete(facts);

  if (archive) {
    pendingJobs.set(facts, archive);

    if (archive.factsBytes !== undefined)
      rememberPayloadSize(facts, archive.factsBytes);

    if (archive.scopes && archive.scopesBytes !== undefined)
      rememberPayloadSize(archive.scopes, archive.scopesBytes);
  }

  return archive?.bytes;
}

/** После передачи первого задания или замены scopes исходный архив повторно не используется. */
export function takePendingParsedBody(
  facts: Fact[],
  scopes: BindingScopes | undefined,
): Uint8Array | undefined {
  const archive = pendingJobs.get(facts);
  pendingJobs.delete(facts);

  return archive && archive.scopes === scopes ? archive.bytes : undefined;
}
