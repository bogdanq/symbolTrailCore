/** Диапазон использования связывается со всеми известными определениями символа. */
import type { Node } from "../../file-graph/types.ts";
import { sourceLinesOf, type TscSession } from "../semantic/session.ts";
import { SCIP_DEF, type ScipDocument, type ScipJson } from "./input.ts";
import { symbolKey, type ScipTargets } from "./targets.ts";

export type ScipUse = ScipTargets & {
  file: string;
  line: number;
  name: string;
  start: number;
  end: number;
};

function documentUses(
  document: ScipDocument,
  file: string,
  definitions: ReadonlyMap<string, ScipTargets>,
  session: TscSession,
): ScipUse[] {
  const uses: ScipUse[] = [];
  const code = session.sources.get(file) ?? "";
  const starts = sourceLinesOf(session, file).starts;

  for (const occurrence of document.occurrences ?? []) {
    const [row, column] = occurrence.range ?? [];
    const roles = occurrence.symbol_roles ?? occurrence.symbolRoles ?? 0;

    if (!occurrence.symbol || row == null || column == null || roles & SCIP_DEF)
      continue;

    const lineStart = starts[row];

    if (lineStart == null) continue;

    const start = lineStart + column;
    const endColumn = occurrence.range?.[2];

    const name =
      occurrence.range?.length === 3 && endColumn != null
        ? code.slice(start, lineStart + endColumn)
        : (code
            .slice(start, starts[row + 1] ?? code.length)
            .match(/^[A-Za-z_$][A-Za-z0-9_$]*/)?.[0] ?? "");

    if (!name) continue;

    const result = definitions.get(symbolKey(file, occurrence.symbol));

    uses.push({
      file,
      line: row + 1,
      name,
      start,
      end: start + name.length,
      targets: result?.targets ?? [],
      complete: result?.complete ?? false,
    });
  }

  return uses;
}

export function collectScipUses(
  json: ScipJson,
  fileMap: Record<string, Node>,
  definitions: ReadonlyMap<string, ScipTargets>,
  session: TscSession,
  ids?: ReadonlySet<string>,
): ScipUse[] {
  const uses: ScipUse[] = [];

  for (const document of json.documents ?? []) {
    const file = document.relative_path ?? document.relativePath;

    if (!file || !fileMap[file] || (ids && !ids.has(file))) continue;

    uses.push(
      ...documentUses(
        document,
        file,
        definitions,
        session,
      ),
    );
  }

  return uses;
}
