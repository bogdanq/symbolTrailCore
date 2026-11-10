/** Наблюдаемые чтения компилятора позволяют проверять внешние зависимости перед reuse. */
import { createHash } from "node:crypto";
import type ts from "typescript";

type Read = {
  file: string;
  source: boolean;
  value: string;
  current: () => string;
};

function fingerprint(value: unknown): string {
  if (value === undefined) return "undefined";

  if (value === null) return "null";

  if (typeof value === "boolean") return value ? "boolean:1" : "boolean:0";

  return createHash("sha256")
    .update(JSON.stringify(value) ?? "undefined")
    .digest("hex");
}

export class CompilerReadSet {
  private readonly reads = new Map<string, Read>();
  readonly fs: ts.System;

  get size(): number {
    return this.reads.size;
  }

  constructor(
    private readonly base: ts.System,
    private readonly sourceVersion?: (file: string) => string | undefined,
  ) {
    this.fs = this.observingSystem();
  }

  private observe<T>(
    kind: string,
    file: string,
    source: boolean,
    read: () => T,
  ): T {
    const value = read();

    const current = () => {
      const version = source ? this.sourceVersion?.(file) : undefined;

      return version === undefined ? fingerprint(read()) : `source:${version}`;
    };

    const version = source ? this.sourceVersion?.(file) : undefined;

    this.reads.set(`${kind}\0${file}`, {
      file,
      source,
      value: version === undefined ? fingerprint(value) : `source:${version}`,
      current,
    });

    return value;
  }

  private observingSystem(): ts.System {
    const base = this.base;

    return {
      ...base,
      readFile: (file) =>
        this.observe(
          "read",
          file,
          true,
          () => base.readFile(file),
        ),
      fileExists: (file) =>
        this.observe(
          "file",
          file,
          false,
          () => base.fileExists(file),
        ),
      directoryExists: (file) =>
        this.observe(
          "directory",
          file,
          false,
          () => base.directoryExists(file),
        ),
      realpath: (file) =>
        this.observe(
          "realpath",
          file,
          false,
          () => base.realpath?.(file) ?? file,
        ),
      getDirectories: (file) =>
        this.observe(
          "directories",
          file,
          false,
          () => base.getDirectories(file),
        ),
      readDirectory: (file, extensions, exclude, include, depth) =>
        this.observe(
          JSON.stringify(["listing", extensions, exclude, include, depth]),
          file,
          false,
          () =>
            base.readDirectory(
              file,
              extensions,
              exclude,
              include,
              depth,
            ),
        ),
    };
  }

  /** Попадание в AST-кеш остаётся наблюдаемым чтением pinned-источника. */
  observeSourceVersion(file: string, version: string): void {
    this.reads.set(`read\0${file}`, {
      file,
      source: true,
      value: `source:${version}`,
      current: () => {
        const current = this.sourceVersion?.(file);

        return current === undefined
          ? fingerprint(this.base.readFile(file))
          : `source:${current}`;
      },
    });
  }

  unchanged(indexedSource?: (file: string) => boolean): boolean {
    for (const read of this.reads.values()) {
      if (read.source && indexedSource?.(read.file)) continue;

      if (read.current() !== read.value) return false;
    }

    return true;
  }

  resolutionsUnchanged(isSource: (file: string) => boolean): boolean {
    for (const read of this.reads.values()) {
      if (read.source && isSource(read.file) && !/\.jsonc?$/i.test(read.file))
        continue;

      if (read.current() !== read.value) return false;
    }

    return true;
  }

  clear(): void {
    this.reads.clear();
  }
}
