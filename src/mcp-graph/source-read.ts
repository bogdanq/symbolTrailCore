import * as fs from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { recordSourceDependency } from "./source-dependencies.ts";

type SourceBody = {
  text: string;
  hash: string;
  lines: string[];
  starts?: number[];
};

/** Отдельный кадр сохраняется через await; вложенные и параллельные чтения изолированы. */
const frames = new AsyncLocalStorage<Map<string, SourceBody>>();

export function withSourceRead<T>(run: () => T): T {
  return frames.run(new Map(), run);
}

/** Текст, строки и отпечаток относятся к одному чтению файла. */
export function readSource(absPath: string): SourceBody | undefined {
  const frame = frames.getStore();
  const cached = frame?.get(absPath);

  if (cached) {
    recordSourceDependency(absPath, cached.hash);

    return cached;
  }

  let text: string;

  try {
    text = fs.readFileSync(absPath, "utf-8");
  }

  catch {
    recordSourceDependency(absPath, undefined);

    return undefined;
  }

  const source: SourceBody = {
    text,
    hash: createHash("sha256").update(text).digest("hex"),
    lines: text.split(/\r?\n/),
  };

  frame?.set(absPath, source);
  recordSourceDependency(absPath, source.hash);

  return source;
}

/** Текст файла по абсолютному пути. Нет файла — undefined. */
export function sourceText(
  absPath: string | null | undefined,
): string | undefined {
  if (!absPath) return undefined;

  return readSource(absPath)?.text;
}

/** Отпечаток того же UTF-8 текста, который читает текущий кадр исходников. */
export function sourceFingerprint(absPath: string): string | undefined {
  return readSource(absPath)?.hash;
}

/** Строки файла из кадра чтения. Повторный вызов не режет текст заново. */
export function sourceLinesAt(
  absPath: string | null | undefined,
): string[] | undefined {
  if (!absPath) return undefined;

  return readSource(absPath)?.lines;
}
