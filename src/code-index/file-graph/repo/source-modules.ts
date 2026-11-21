/** Публичный путь снимка → кандидаты исходников, общие для file-graph и TSC. */
import * as path from "node:path";
import { existingModule } from "../existing-module.ts";
import type { FederationConfig } from "../../lang/javascript/federation-config.ts";
import { readFederationConfig } from "./federation-config.ts";
import { pathsForExportKey, readPackageJson } from "./pkg-exports.ts";
import type { RootSnapshot } from "./repo-index.ts";
import type { FileSystem } from "../../ts-runtime/fs.ts";

export type SourceModule = {
  root: string;
  sourceRoot?: string;
  federation?: FederationConfig;
  exports: unknown;
  packageType?: unknown;
  files: Set<string>;
};

function federationOf(
  snapshot: RootSnapshot,
  sources?: FileSystem,
): FederationConfig | undefined {
  if (snapshot.exposes === undefined) {
    return readFederationConfig(snapshot.path, sources);
  }

  const exposes = Object.fromEntries(
    Object.entries(snapshot.exposes).map(([key, target]) => [
      key === "." ? "." : `./${key.replace(/^\.\//, "")}`,
      target,
    ]),
  );

  return { name: snapshot.federationName ?? snapshot.name, exposes };
}

export function sourceModulesOf(
  snapshots: RootSnapshot[],
  sources?: FileSystem,
): Map<string, SourceModule> {
  return new Map(
    snapshots.map((snapshot) => {
      const pkg = readPackageJson(snapshot.path, sources);

      return [
        snapshot.name,
        {
          root: snapshot.path,
          sourceRoot: snapshot.sourceRoot,
          federation: federationOf(snapshot, sources),
          exports: pkg?.exports,
          packageType: pkg?.type,
          files: new Set(
            Object.values(snapshot.fileMap).map((file) => file.absPath),
          ),
        },
      ];
    }),
  );
}

export function sourceCandidates(
  module: SourceModule,
  key: string,
  useExports = true,
): string[] {
  const exposed = module.federation?.exposes[key];

  if (exposed) return [path.resolve(module.root, exposed)];

  const tail = key === "." ? "" : key.slice(2);

  const roots = module.sourceRoot
    ? [path.resolve(module.root, module.sourceRoot), module.root]
    : [module.root];

  const fallback = roots.map((root) => path.join(root, tail));

  const listed = useExports
    ? pathsForExportKey(
        module.root,
        module.exports,
        key,
      )
    : undefined;

  if (listed?.length === 0) return [];

  return [...(listed ?? []), ...fallback];
}

export function sourceFileOf(
  module: SourceModule,
  key: string,
  extensions: string[],
  indexFiles: string[],
  fileExists?: (file: string) => boolean,
): string | undefined {
  for (const candidate of sourceCandidates(module, key)) {
    const file = existingModule(
      candidate,
      extensions,
      indexFiles,
      fileExists,
    );

    if (file && module.files.has(file)) return file;
  }

  return undefined;
}
