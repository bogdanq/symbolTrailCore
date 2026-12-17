/** Пояснения к месту использования, общие для входящих и исходящих связей. */
import type { FactPoint, FactSite, QuerySource } from "../../../types.ts";
import { formatLoc, oneLine } from "../shared/index.ts";
import { declarationColumn } from "../shared/column.ts";
import { libSourceText } from "../shared/lines.ts";
import { indexedDeclaration } from "../shared/source.ts";

export type View = "incoming" | "possible incoming" | "outgoing";

function address(
  src: QuerySource,
  target: NonNullable<FactSite["origin"]>,
  ownRepo: string | undefined,
  resultName?: string,
): string | undefined {
  const { file, symbol, repo } = target;
  const suffix = repo && repo !== ownRepo ? ` repo ${repo}` : "";

  const row =
    symbol && indexedDeclaration(src, { file, symbol, repo: repo ?? ownRepo });

  // У результата вызова via раскрывает лишь другое имя конечной функции.
  if (
    resultName !== undefined &&
    (!row ||
      row.fact.name === resultName ||
      (row.fact.declKind !== "function" && row.fact.declKind !== "method"))
  )
    return;

  if (row) {
    const column = declarationColumn(src, row);
    const start = row.fact.name_start ?? row.fact.span_start;
    const offset = column == null && start != null ? `@${start}` : "";

    return `${row.fact.name} ${formatLoc(
      row.file,
      row.fact.line,
      column,
    )}${offset}${suffix}`;
  }

  const location =
    !symbol || symbol.startsWith(`${file}/`)
      ? (symbol ?? file)
      : `${file}:${symbol}`;

  return `${location}${suffix}`;
}

function originMark(
  src: QuerySource,
  site: FactSite,
  of: FactPoint,
  outgoing: boolean,
): string | undefined {
  const { origin, resultUsage, originResolution, targetCandidates } = site;

  if (!origin) return;

  if (!outgoing) {
    if (
      !origin.symbol ||
      (origin.file === of.file &&
        origin.symbol === of.symbol &&
        (origin.repo ?? site.repo) === of.repo)
    )
      return;

    if (
      resultUsage &&
      (targetCandidates || originResolution?.target !== "declaration")
    )
      return;
  }

  const label = address(
    src,
    origin,
    site.repo,
    !outgoing && resultUsage ? site.name : undefined,
  );

  if (label !== undefined) return `${outgoing ? "→" : "via"} ${label}`;
}

export function placeDetails(
  src: QuerySource,
  site: FactSite,
  of: FactPoint,
  view: View,
): string {
  const { args, binding, jsxAttr, likely, origin, targetCandidates } = site;

  const shared =
    "contextDirection" in site &&
    (site.contextDirection === "both" ||
      site.contextDirection === "possible-outgoing");

  const parts: string[] = [];

  if (args?.length) parts.push(`args ${oneLine(args.join(", "))}`);

  const mark = originMark(
    src,
    site,
    of,
    view === "outgoing" || shared,
  );

  if (mark) parts.push(mark);

  const library = libSourceText(site);

  if (library) parts.push(library);

  if (
    binding &&
    !site.resultUsage &&
    (binding.file !== origin?.file ||
      binding.symbol !== origin.symbol ||
      (binding.repo ?? site.repo) !== (origin.repo ?? site.repo))
  ) {
    const label = address(
      src,
      binding,
      site.repo,
    );

    if (label !== undefined) parts.push(`binding ${label}`);
  }

  if (view === "possible incoming" && targetCandidates)
    parts.push(
      `${targetCandidates.reason}${targetCandidates.complete ? "" : " · partial"}`,
    );

  else if (targetCandidates)
    parts.push(`possible targets ${targetCandidates.targets.length}`);

  else if (view === "outgoing" && !origin && !library && !binding)
    parts.push("unresolved");

  if (likely) parts.push(`likely ${likely}`);

  if (jsxAttr) parts.push(`JSX ${oneLine(jsxAttr)}`);

  if (shared) parts.push("also outgoing");

  return parts.join(" · ");
}
