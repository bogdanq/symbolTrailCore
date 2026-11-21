import type ts from "typescript";

export type CachedSource = {
  source: ts.SourceFile;
  settings: string;
  version?: string;
  languageVersion: ts.ScriptTarget;
  impliedNodeFormat: ts.ResolutionMode;
  jsDocParsingMode: ts.JSDocParsingMode | undefined;
};

export type SourceCache = Map<string, CachedSource>;

export type SourceStatistics = { created: number; reused: number };

const SOURCE_CACHE_BYTES = 64 * 1024 * 1024;
const SOURCE_CACHE_ENTRIES = 512;
const AST_NODE_BYTES = 128;

/** Ограниченный кеш синтаксиса исполнителя не удерживает Program и checker проектов. */
export class BoundedSourceCache {
  private readonly entries = new Map<
    string,
    { source: CachedSource; bytes: number }
  >();

  private bytes = 0;

  constructor(
    private readonly maxBytes = SOURCE_CACHE_BYTES,
    private readonly maxEntries = SOURCE_CACHE_ENTRIES,
  ) {}

  get(key: string): CachedSource | undefined {
    const entry = this.entries.get(key);

    if (!entry) return undefined;

    this.entries.delete(key);
    this.entries.set(key, entry);

    return entry.source;
  }

  set(key: string, source: CachedSource): void {
    const previous = this.entries.get(key);

    if (previous) {
      this.bytes -= previous.bytes;
      this.entries.delete(key);
    }

    // TS хранит счётчик в JS; запас на узлы ограничивает кеш без нового обхода AST.
    const count: unknown = Reflect.get(source.source, "nodeCount");

    const bytes =
      source.source.text.length * 2 +
      (typeof count === "number" ? count : source.source.text.length) *
        AST_NODE_BYTES;

    if (bytes > this.maxBytes || this.maxEntries < 1) return;

    while (
      this.entries.size >= this.maxEntries ||
      this.bytes + bytes > this.maxBytes
    ) {
      const oldest = this.entries.entries().next().value;

      if (!oldest) break;

      this.entries.delete(oldest[0]);
      this.bytes -= oldest[1].bytes;
    }

    this.entries.set(key, { source, bytes });
    this.bytes += bytes;
  }

  clear(): void {
    this.entries.clear();
    this.bytes = 0;
  }
}

export { sourceReader } from "./source-reader.ts";
