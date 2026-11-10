/** Ближайший package.json задаёт границу пакета даже без корректного имени. */
import * as fs from "node:fs";
import * as path from "node:path";

type PackageIdentity = { root: string; name: string; version?: string };

type PackageMetadata =
  | { kind: "package"; identity: PackageIdentity }
  | { kind: "missing" }
  | { kind: "invalid" };

export type PackageIdentities = Map<string, PackageMetadata>;

const PACKAGE_JSON_HOPS = 8;

function readPackage(directory: string): PackageMetadata {
  let metadata: unknown;

  try {
    metadata = JSON.parse(
      fs.readFileSync(path.join(directory, "package.json"), "utf8"),
    ) as unknown;
  }

  catch (error) {
    if (error instanceof SyntaxError) return { kind: "invalid" };

    if (
      error instanceof Error &&
      "code" in error &&
      (error.code === "ENOENT" || error.code === "ENOTDIR")
    )
      return { kind: "missing" };

    throw error;
  }

  if (
    !metadata ||
    typeof metadata !== "object" ||
    !("name" in metadata) ||
    typeof metadata.name !== "string" ||
    metadata.name.length === 0
  )
    return { kind: "invalid" };

  const version =
    "version" in metadata && typeof metadata.version === "string"
      ? metadata.version
      : undefined;

  return {
    kind: "package",
    identity: {
      root: directory,
      name: metadata.name,
      ...(version ? { version } : {}),
    },
  };
}

function nearestPackage(
  directory: string,
  read: (directory: string) => PackageMetadata,
  maxHops = Infinity,
): PackageIdentity | undefined {
  for (let hop = 0; hop < maxHops; hop++) {
    const metadata = read(directory);

    if (metadata.kind === "package") return metadata.identity;

    if (metadata.kind === "invalid") return undefined;

    const parent = path.dirname(directory);

    if (parent === directory) return undefined;

    directory = parent;
  }

  return undefined;
}

export function packageIdentity(
  directory: string,
  cache: PackageIdentities,
): PackageIdentity | undefined {
  return nearestPackage(directory, (current) => {
    const metadata = cache.get(current) ?? readPackage(current);
    cache.set(current, metadata);

    return metadata;
  });
}

/** Совместимый поиск имени не кэширует ошибки чтения и сохраняет предел глубины. */
export function packageName(
  absFile: string,
  directories?: Map<string, string | undefined>,
): string | undefined {
  try {
    return nearestPackage(
      path.dirname(absFile),
      (directory) => {
        if (directories?.has(directory)) {
          const name = directories.get(directory);

          return name
            ? { kind: "package", identity: { root: directory, name } }
            : { kind: "invalid" };
        }

        const metadata = readPackage(directory);

        if (metadata.kind === "package")
          directories?.set(directory, metadata.identity.name);

        return metadata;
      },
      PACKAGE_JSON_HOPS,
    )?.name;
  }

  catch {
    // Публичный необязательный поиск имени исторически возвращает отсутствие при I/O-ошибке.
    return undefined;
  }
}
