/** Разрешение виртуального node_modules через пакеты и exports соседних снимков. */
import * as path from "path";
import {
  sourceCandidates,
  sourceFileOf,
  type SourceModule,
} from "../../../file-graph/repo/source-modules.ts";
import { pathsForExportKey } from "../../../file-graph/repo/pkg-exports.ts";
import { assembleJavascriptPack } from "../../../lang/javascript/pack.ts";

const NODE_MODULES = "/node_modules";
const PACKAGE_PREFIX = `${NODE_MODULES}/`;

const SOURCE_LANGUAGE = assembleJavascriptPack(() => []);

type VirtualTarget = {
  path?: string;
  directory?: true;
  manifest?: string;
  missing?: true;
};

function createManifestReader(fileExists?: (file: string) => boolean) {
  const manifests = new Map<SourceModule, string | undefined>();

  return (module: SourceModule): string | undefined => {
    if (manifests.has(module)) return manifests.get(module);

    const entry = sourceFileOf(
      module,
      ".",
      SOURCE_LANGUAGE.extensions,
      SOURCE_LANGUAGE.indexFiles,
      fileExists,
    );

    const relative = entry
      ? `./${path.relative(module.root, entry).split(path.sep).join("/")}`
      : undefined;

    const manifest = relative
      ? JSON.stringify({
          type: module.packageType,
          main: relative,
          types: relative,
        })
      : undefined;

    manifests.set(module, manifest);

    return manifest;
  };
}

function resolveSourcePath(
  module: SourceModule,
  subpath: string,
  directory: boolean,
  isDirectory: (file: string) => boolean,
  fileExists?: (file: string) => boolean,
): VirtualTarget {
  const extension = path.extname(subpath);
  const exposeKey = `./${SOURCE_LANGUAGE.extensions.includes(extension) ? subpath.slice(0, -extension.length) : subpath}`;

  const mapped =
    Boolean(module.federation?.exposes[exposeKey]) ||
    pathsForExportKey(
      module.root,
      module.exports,
      exposeKey,
    ) !== undefined;

  const key = mapped ? exposeKey : `./${subpath}`;
  const candidates = sourceCandidates(module, key);

  if (candidates.length === 0) return { missing: true };

  if (directory) {
    const candidate = candidates.find(isDirectory);

    return candidate
      ? { path: candidate }
      : mapped
        ? { missing: true }
        : { path: path.join(module.root, subpath) };
  }

  const file = sourceFileOf(
    module,
    key,
    SOURCE_LANGUAGE.extensions,
    SOURCE_LANGUAGE.indexFiles,
    fileExists,
  );

  if (
    file &&
    (!SOURCE_LANGUAGE.extensions.includes(extension) ||
      path.extname(file) === extension)
  )
    return { path: file };

  return mapped ? { missing: true } : { path: path.join(module.root, subpath) };
}

function packageScopes(aliases: ReadonlyMap<string, SourceModule | null>) {
  const scopes = new Set<string>();
  let packageCount = 0;

  for (const [name, root] of aliases) {
    if (root == null) continue;

    packageCount += 1;

    if (!name.startsWith("@")) continue;

    const separator = name.indexOf("/");

    if (separator > 0) scopes.add(name.slice(0, separator));
  }

  return { scopes, packageCount };
}

export function createVirtualPackageResolver(
  aliases: ReadonlyMap<string, SourceModule | null>,
  isDirectory: (file: string) => boolean,
  fileExists?: (file: string) => boolean,
) {
  const { scopes, packageCount } = packageScopes(aliases);

  const manifestOf = createManifestReader(fileExists);

  return (
    absolutePath: string,
    directory = false,
  ): VirtualTarget | undefined => {
    const normalized = path.normalize(absolutePath).split(path.sep).join("/");

    if (normalized.endsWith(NODE_MODULES) && packageCount > 0) {
      return { directory: true };
    }

    let marker = normalized.lastIndexOf(PACKAGE_PREFIX);

    while (marker >= 0) {
      const tail = normalized.slice(marker + PACKAGE_PREFIX.length);
      let separator = tail.indexOf("/");

      if (tail.startsWith("@")) {
        if (separator < 0 && scopes.has(tail)) return { directory: true };

        if (separator >= 0) separator = tail.indexOf("/", separator + 1);
      }

      const name = separator < 0 ? tail : tail.slice(0, separator);
      const module = aliases.get(name);

      if (module != null) {
        if (separator < 0) return { path: module.root };

        const subpath = tail.slice(separator + 1);

        if (subpath === "package.json")
          return {
            path: path.join(module.root, subpath),
            manifest: manifestOf(module),
          };

        return resolveSourcePath(
          module,
          subpath,
          directory,
          isDirectory,
          fileExists,
        );
      }

      // Неизвестная вложенная зависимость может лежать внутри известного пакета.
      marker =
        marker > 0 ? normalized.lastIndexOf(PACKAGE_PREFIX, marker - 1) : -1;
    }

    return undefined;
  };
}
