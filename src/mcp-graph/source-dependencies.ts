import { AsyncLocalStorage } from "node:async_hooks";

export type SourceDependency = { file: string; hash: string | undefined };

type Dependencies = Map<string, Set<string | undefined>>;

const captures = new AsyncLocalStorage<readonly Dependencies[]>();

/** Вложенный сбор сохраняет зависимости и собственного, и внешнего результата. */
export function recordSourceDependency(
  file: string,
  hash: string | undefined,
): void {
  for (const dependencies of captures.getStore() ?? []) {
    const hashes = dependencies.get(file) ?? new Set<string | undefined>();

    hashes.add(hash);
    dependencies.set(file, hashes);
  }
}

export async function withSourceDependencies<Value>(
  run: () => Value | Promise<Value>,
): Promise<{ value: Value; dependencies: readonly SourceDependency[] }> {
  const dependencies: Dependencies = new Map();

  const value = await captures.run(
    [...(captures.getStore() ?? []), dependencies],
    run,
  );

  return {
    value,
    // Разные состояния одного файла нельзя заменить только последним наблюдением.
    dependencies: [...dependencies].flatMap(([file, hashes]) =>
      [...hashes].map((hash) => ({ file, hash })),
    ),
  };
}

/** Читатель передаётся явно, чтобы сбор зависимостей не импортировал слой исходников. */
export function sourceDependenciesCurrent(
  dependencies: readonly SourceDependency[],
  readFingerprint: (file: string) => string | undefined,
): boolean {
  return dependencies.every(({ file, hash }) => readFingerprint(file) === hash);
}
