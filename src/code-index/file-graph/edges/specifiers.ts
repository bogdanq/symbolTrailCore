import type { EdgeIndexes } from "./indexes.ts";
import { ALL_SPECIFIERS, type SpecifierEdge } from "./model.ts";

export function mergeSpecifiers(a: string[], b: string[]): string[] {
  const names = new Set<string>();

  for (const list of [a, b]) {
    for (const name of list) {
      if (name !== ALL_SPECIFIERS) names.add(name);
    }
  }

  if (names.size > 0) return [...names];

  return [ALL_SPECIFIERS];
}

function mergeLine(existing: number | undefined, incoming: number | undefined) {
  if (incoming == null) return existing;

  if (existing == null) return incoming;

  return Math.min(existing, incoming);
}

export function mergeNameLine(
  existing: Record<string, number> | undefined,
  incoming: Record<string, number> | undefined,
): Record<string, number> | undefined {
  if (!incoming) return existing;

  const out = existing ?? {};
  let hasIncoming = false;

  for (const [name, line] of Object.entries(incoming)) {
    hasIncoming = true;

    const prev = Object.prototype.hasOwnProperty.call(out, name)
      ? out[name]
      : undefined;

    if (prev == null || line < prev)
      Object.defineProperty(
        out,
        name,
        {
          value: line,
          enumerable: true,
          configurable: true,
          writable: true,
        },
      );
  }

  return hasIncoming || Object.keys(out).length > 0 ? out : undefined;
}

export function mergeSpecifierEdge(
  edge: SpecifierEdge,
  incoming: SpecifierEdge,
  indexes?: EdgeIndexes,
) {
  const { specifiers, line, nameLine } = incoming;

  const names = indexes?.specifierNames(edge) ?? new Set(edge.specifiers);
  const statementLine = mergeLine(edge.line, line);

  if (statementLine !== edge.line && edge.line != null) {
    for (const name of edge.specifiers) {
      if (
        name === ALL_SPECIFIERS ||
        (edge.nameLine &&
          Object.prototype.hasOwnProperty.call(edge.nameLine, name))
      )
        continue;

      edge.nameLine = mergeNameLine(edge.nameLine, { [name]: edge.line });
    }
  }

  let removed = false;

  for (const name of specifiers) {
    if (name === ALL_SPECIFIERS) continue;

    const previous =
      edge.nameLine && Object.prototype.hasOwnProperty.call(edge.nameLine, name)
        ? edge.nameLine[name]
        : names.has(name)
          ? edge.line
          : undefined;

    const incoming =
      nameLine && Object.prototype.hasOwnProperty.call(nameLine, name)
        ? nameLine[name]
        : line;

    const at = mergeLine(previous, incoming);

    if (at != null && at !== statementLine)
      edge.nameLine = mergeNameLine(edge.nameLine, { [name]: at });

    else if (
      edge.nameLine &&
      Object.prototype.hasOwnProperty.call(edge.nameLine, name)
    ) {
      delete edge.nameLine[name];
      removed = true;
    }
  }

  if (removed && edge.nameLine && !Object.keys(edge.nameLine).length)
    delete edge.nameLine;

  if (indexes) indexes.mergeSpecifiers(edge, specifiers);

  else edge.specifiers = mergeSpecifiers(edge.specifiers, specifiers);

  edge.line = statementLine;
}
