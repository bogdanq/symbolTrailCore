/** Рёбра файлового графа: `out` (я импортирую) и зеркало `in`. Не `imports`/`importedBy`. */
import type { EdgeKind, ImportRange, InEdge, Node, OutEdge } from "./types.ts";

function edgeKey(
  file: string,
  kind: EdgeKind,
  repo?: string,
  sideEffect?: true,
  line?: number,
  importRange?: ImportRange,
): string {
  return JSON.stringify([
    repo ?? "",
    file,
    kind,
    sideEffect ?? false,
    sideEffect ? (line ?? null) : null,
    sideEffect ? (importRange?.column ?? null) : null,
  ]);
}

/** Индексы только для одного построения рёбер; массивы Node остаются форматом графа. */
export class EdgeIndexes {
  private readonly outgoing = new Map<Node, Map<string, OutEdge>>();
  private readonly incoming = new Map<Node, Map<string, InEdge>>();
  private readonly names = new Map<SpecifierEdge, Set<string>>();

  specifierNames(edge: SpecifierEdge): Set<string> {
    let names = this.names.get(edge);

    if (!names) {
      names = new Set(edge.specifiers.filter((name) => name !== "*"));
      edge.specifiers = names.size ? [...names] : ["*"];
      this.names.set(edge, names);
    }

    return names;
  }

  mergeSpecifiers(edge: SpecifierEdge, incoming: string[]): void {
    const names = this.specifierNames(edge);

    for (const name of incoming) {
      if (name === "*" || names.has(name)) continue;

      if (names.size === 0) edge.specifiers = [];

      names.add(name);
      edge.specifiers.push(name);
    }
  }

  out(node: Node): Map<string, OutEdge> {
    let index = this.outgoing.get(node);

    if (!index) {
      index = new Map();

      for (const edge of node.out) {
        const key = edgeKey(
          edge.to,
          edge.kind,
          edge.repo,
          edge.sideEffect,
          edge.line,
          edge.importRange,
        );

        if (!index.has(key)) index.set(key, edge);
      }

      this.outgoing.set(node, index);
    }

    return index;
  }

  in(node: Node): Map<string, InEdge> {
    let index = this.incoming.get(node);

    if (!index) {
      index = new Map();

      for (const edge of node.in) {
        const key = edgeKey(
          edge.from,
          edge.kind,
          edge.repo,
          edge.sideEffect,
          edge.line,
          edge.importRange,
        );

        if (!index.has(key)) index.set(key, edge);
      }

      this.incoming.set(node, index);
    }

    return index;
  }
}

export function mergeSpecifiers(a: string[], b: string[]): string[] {
  const names = new Set<string>();

  for (const list of [a, b]) {
    for (const name of list) {
      if (name !== "*") names.add(name);
    }
  }

  if (names.size > 0) return [...names];

  return ["*"];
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

type SpecifierEdge = {
  specifiers: string[];
  line?: number;
  nameLine?: Record<string, number>;
};

function mergeSpecifierEdge(
  edge: SpecifierEdge,
  specifiers: string[],
  line?: number,
  nameLine?: Record<string, number>,
  indexes?: EdgeIndexes,
) {
  const names = indexes?.specifierNames(edge) ?? new Set(edge.specifiers);
  const statementLine = mergeLine(edge.line, line);

  if (statementLine !== edge.line && edge.line != null) {
    for (const name of edge.specifiers) {
      if (
        name === "*" ||
        (edge.nameLine &&
          Object.prototype.hasOwnProperty.call(edge.nameLine, name))
      )
        continue;

      edge.nameLine = mergeNameLine(edge.nameLine, { [name]: edge.line });
    }
  }

  let removed = false;

  for (const name of specifiers) {
    if (name === "*") continue;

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

function specifierFields(
  line?: number,
  nameLine?: Record<string, number>,
  repo?: string,
) {
  const lines = mergeNameLine(undefined, nameLine);

  return {
    ...(line != null ? { line } : {}),
    ...(lines ? { nameLine: lines } : {}),
    ...(repo ? { repo } : {}),
  };
}

export function addImport(
  node: Node,
  to: string,
  kind: EdgeKind,
  specifiers: string[],
  line?: number,
  nameLine?: Record<string, number>,
  repo?: string,
  indexes?: EdgeIndexes,
  sideEffect?: true,
  importRange?: ImportRange,
) {
  const repoKey = repo ?? "";
  const index = indexes?.out(node);

  const key = edgeKey(
    to,
    kind,
    repo,
    sideEffect,
    line,
    importRange,
  );

  const existing = index
    ? index.get(key)
    : node.out.find(
        (edge) =>
          edge.to === to &&
          edge.kind === kind &&
          (edge.repo ?? "") === repoKey &&
          edge.sideEffect === sideEffect &&
          (!sideEffect ||
            (edge.line === line &&
              edge.importRange?.column === importRange?.column)),
      );

  if (existing) {
    mergeSpecifierEdge(
      existing,
      specifiers,
      line,
      nameLine,
      indexes,
    );

    return;
  }

  const edge: OutEdge = {
    to,
    specifiers,
    kind,
    ...(sideEffect ? { sideEffect } : {}),
    ...(importRange ? { importRange: { ...importRange } } : {}),
    ...specifierFields(
      line,
      nameLine,
      repoKey,
    ),
  };

  node.out.push(edge);
  index?.set(key, edge);
}

export function createImportedByEdges(
  node: Node,
  from: string,
  kind: EdgeKind,
  specifiers: string[],
  line?: number,
  nameLine?: Record<string, number>,
  repo?: string,
  indexes?: EdgeIndexes,
  sideEffect?: true,
  importRange?: ImportRange,
) {
  const repoKey = repo ?? "";
  const index = indexes?.in(node);

  const key = edgeKey(
    from,
    kind,
    repo,
    sideEffect,
    line,
    importRange,
  );

  const existing = index
    ? index.get(key)
    : node.in.find(
        (edge) =>
          edge.from === from &&
          edge.kind === kind &&
          (edge.repo ?? "") === repoKey &&
          edge.sideEffect === sideEffect &&
          (!sideEffect ||
            (edge.line === line &&
              edge.importRange?.column === importRange?.column)),
      );

  if (existing) {
    mergeSpecifierEdge(
      existing,
      specifiers,
      line,
      nameLine,
      indexes,
    );

    return;
  }

  const edge: InEdge = {
    from,
    kind,
    specifiers: [...specifiers],
    ...(sideEffect ? { sideEffect } : {}),
    ...(importRange ? { importRange: { ...importRange } } : {}),
    ...specifierFields(
      line,
      nameLine,
      repoKey,
    ),
  };

  node.in.push(edge);
  index?.set(key, edge);
}
