/** Ближайший package.json задаёт границу пакета даже без корректного имени. */
import * as fs from "node:fs";
import * as path from "node:path";

type PackageIdentity = { root: string; name: string; version?: string };

type PackageMetadata =
  | { kind: "package"; identity: PackageIdentity }
  | { kind: "missing" }
  | { kind: "invalid" };

export type PackageIdentities = Map<string, PackageMetadata>;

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
): PackageIdentity | undefined {
  while (true) {
    const metadata = read(directory);

    if (metadata.kind === "package") return metadata.identity;

    if (metadata.kind === "invalid") return undefined;

    const parent = path.dirname(directory);

    if (parent === directory) return undefined;

    directory = parent;
  }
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
