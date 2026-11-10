import * as fs from "node:fs";
import type { FileSystem } from "../../../ts-runtime/fs.ts";
import type { createVirtualPackageResolver } from "./virtual-packages.ts";
import { missingPath } from "../../../ts-runtime/file-errors.ts";

type PackageReaders = Pick<
  FileSystem,
  "readFile" | "readFileVersion" | "readDirectory" | "realpath"
>;

export function packageReaders(
  resolveVirtual: ReturnType<typeof createVirtualPackageResolver>,
  sources?: FileSystem,
): PackageReaders {
  return {
    readFile(absolutePath) {
      const source = sources?.readFile?.(absolutePath);

      if (source !== undefined) return source;

      const resolved = resolveVirtual(absolutePath);

      if (resolved?.manifest) return resolved.manifest;

      if (resolved?.missing) return null;

      const target = resolved?.path;

      if (target == null) return undefined;

      const pinned = sources?.readFile?.(target);

      if (pinned !== undefined) return pinned;

      try {
        return fs.readFileSync(target, "utf-8");
      }

      catch (error) {
        if (missingPath(error)) return null;

        throw error;
      }
    },

    readFileVersion(absolutePath) {
      const version = sources?.readFileVersion?.(absolutePath);

      if (version !== undefined) return version;

      const target = resolveVirtual(absolutePath)?.path;

      return target ? sources?.readFileVersion?.(target) : undefined;
    },

    readDirectory(directory, extensions, exclude, include, depth) {
      return sources?.readDirectory?.(
        resolveVirtual(directory, true)?.path ?? directory,
        extensions,
        exclude,
        include,
        depth,
      );
    },

    realpath(absolutePath) {
      const source = sources?.realpath?.(absolutePath);

      if (source !== undefined) return source;

      const target = resolveVirtual(absolutePath)?.path;

      return target == null
        ? undefined
        : (sources?.realpath?.(target) ?? target);
    },
  };
}
