import { AsyncLocalStorage } from "node:async_hooks";
import { withSourceRead } from "../../../../snippet.ts";
import { withQueryRead } from "../../../../store/index.ts";
import type { DeclRow, FactSite, QuerySource } from "../../../../types.ts";
import type { BindingFile } from "../bindings.ts";
import { declarationReader } from "../declaration.ts";

export type SourceRange = { start: number; end: number };

export type SourceFrame = {
  files: Map<QuerySource, Map<string, BindingFile>>;
  readers: Map<QuerySource, ReturnType<typeof declarationReader>>;
  shown: Map<string, SourceRange[]>;
};

const frames = new AsyncLocalStorage<SourceFrame>();

function sourceFrame(parent?: SourceFrame): SourceFrame {
  return {
    files: parent?.files ?? new Map(),
    readers: parent?.readers ?? new Map(),
    shown: new Map(),
  };
}

export function currentSourceFrame(): SourceFrame | undefined {
  return frames.getStore();
}

/** Один кадр чтения и дедупликации исходников логической карточки. */
export function withCardSources<T>(run: () => T): T {
  if (frames.getStore()) return run();

  return withQueryRead(() =>
    frames.run(sourceFrame(), () => withSourceRead(run)),
  );
}

/** Чтение общее для пакета; покрытие исходников изолировано для каждой карточки. */
export function withIsolatedCardSources<T>(run: () => T): T {
  return withCardSources(() => frames.run(sourceFrame(frames.getStore()), run));
}

export function indexedDeclaration(
  src: QuerySource,
  target: { file: string; symbol: string; repo?: string },
): DeclRow | undefined {
  const frame = frames.getStore();
  let reader = frame?.readers.get(src);

  if (!reader) {
    reader = declarationReader(src);
    frame?.readers.set(src, reader);
  }

  return reader(target);
}

export function parentDeclaration(
  src: QuerySource,
  site: FactSite,
): DeclRow | undefined {
  if (!site.parent) return undefined;

  return indexedDeclaration(src, {
    file: site.file,
    symbol: site.parent,
    repo: site.repo,
  });
}

export function sourceFileKey(row: { file: string; repo?: string }): string {
  return JSON.stringify([row.repo, row.file]);
}

/** Только строки текущего исходника, уже включённые в этот ответ. */
export function sourceCovered(site: {
  file: string;
  repo?: string;
  line?: number;
}): boolean {
  const { line } = site;

  if (line == null) return false;

  return (
    frames
      .getStore()
      ?.shown.get(sourceFileKey(site))
      ?.some((range) => line >= range.start && line <= range.end) ?? false
  );
}
