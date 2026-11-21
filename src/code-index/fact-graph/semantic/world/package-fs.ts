/** Адаптер виртуальных пакетов к FS компилятора и кэш статусов одного мира. */
import type { FileSystem } from "../../../ts-runtime/fs.ts";
import type { SourceModule } from "../../../file-graph/repo/source-modules.ts";
import { createVirtualPackageResolver } from "./virtual-packages.ts";
import { indexedDirectories, packageStatuses, stat } from "./package-status.ts";
import { packageReaders } from "./package-readers.ts";

export function createPackageFileSystem(
  aliases: ReadonlyMap<string, SourceModule | null>,
  sources?: FileSystem,
) {
  const directories =
    sources && !sources.directoryExists
      ? indexedDirectories(aliases)
      : undefined;

  const fileExists = (file: string) =>
    sources?.fileExists?.(file) ?? Boolean(stat(file)?.isFile());

  const directoryExists = (directory: string) =>
    sources?.directoryExists?.(directory) ??
    (directories?.has(directory) || Boolean(stat(directory)?.isDirectory()));

  const resolveVirtual = createVirtualPackageResolver(
    aliases,
    directoryExists,
    sources ? fileExists : undefined,
  );

  const fileSystem: FileSystem = {
    ...packageStatuses(
      resolveVirtual,
      sources,
      directories,
      fileExists,
      directoryExists,
    ),
    ...packageReaders(resolveVirtual, sources),
  };

  return {
    fs: fileSystem,
    physicalPath(absolutePath: string) {
      const target = resolveVirtual(absolutePath)?.path ?? absolutePath;

      return sources?.realpath?.(target) ?? target;
    },
  };
}
