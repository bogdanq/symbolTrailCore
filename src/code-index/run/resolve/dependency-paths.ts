import path from "node:path";

const SOURCE_EXTENSIONS = [
  ".ts",
  ".tsx",
  ".d.ts",
  ".js",
  ".jsx",
  ".mts",
  ".cts",
];

export function relativeImportCandidates(imported: string): string[] {
  const candidates = [
    imported,
    imported.replace(/\.(?:mjs|cjs|jsx|js)$/i, (extension) =>
      extension.replace("js", "ts"),
    ),
  ];

  for (const extension of SOURCE_EXTENSIONS) {
    candidates.push(
      `${imported}${extension}`,
      path.join(imported, `index${extension}`),
    );
  }

  return candidates;
}

export function dependencyClosure(
  initial: Iterable<string>,
  dependencies: (name: string) => Iterable<string>,
): Set<string> {
  const needed = new Set(initial);
  const pending = [...needed];

  for (let cursor = 0; cursor < pending.length; cursor += 1) {
    const current = pending[cursor];

    if (current === undefined) continue;

    for (const dependency of dependencies(current)) {
      if (needed.has(dependency)) continue;

      needed.add(dependency);
      pending.push(dependency);
    }
  }

  return needed;
}
