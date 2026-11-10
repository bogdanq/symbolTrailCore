/** Полный набор записанных форм; текущие сниппеты не меняют область курсора. */
import { searchCallsQuery } from "../../search/index.ts";
import type { FactSite, QuerySource } from "../../../types.ts";
import { CARD_ALL } from "../shared/limits.ts";
import { calleeText } from "../shared/lines.ts";
import { orderedPlaces } from "../shared/continuation.ts";
import { repoFileKey } from "../shared/repo.ts";
import type { ShapeArgs } from "./args.ts";

export type CallForm = { form: string; sites: FactSite[] };
export type ShapeModel = { forms: CallForm[]; total: number; files: number };

export function loadShape(
  src: QuerySource,
  args: ShapeArgs,
): ShapeModel | { error: string } {
  const result = searchCallsQuery(src, {
    name: args.name,
    argsCount: args.argsCount,
    object: args.object,
    isNew: args.isNew,
    file: args.file,
    repo: args.repo,
    format: "page",
    limit: CARD_ALL,
  });

  if (result.error) return { error: result.error };

  const at = new Map<string, CallForm>();
  const files = new Set<string>();

  for (const site of result.sites) {
    const form = calleeText(site, true);
    let bucket = at.get(form);

    if (!bucket) {
      bucket = { form, sites: [] };
      at.set(form, bucket);
    }

    bucket.sites.push(site);
    files.add(repoFileKey(site));
  }

  const forms = [...at.values()].sort(
    (a, b) => b.sites.length - a.sites.length || a.form.localeCompare(b.form),
  );

  for (const form of forms) form.sites = orderedPlaces(form.sites);

  return { forms, total: result.sites.length, files: files.size };
}
