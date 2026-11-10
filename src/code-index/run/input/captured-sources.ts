/** Захваченные байты одного запуска доступны parse, TS и подготовке публикации. */
import { AsyncLocalStorage } from "node:async_hooks";
import type ts from "typescript";
import type { SharedSourceCapture } from "../../ts-runtime/shared-files.ts";
import { typescriptText } from "../../ts-runtime/source-text.ts";

export type CapturedSource = SharedSourceCapture & {
  mtimeNs: string;
};

export type CapturedSourceReader = (file: string) => CapturedSource | undefined;

const readers = new AsyncLocalStorage<{
  read: CapturedSourceReader;
  buffers?: () => Iterable<SharedArrayBuffer>;
  known?: (file: string) => boolean;
}>();

export function withCapturedSources<T>(
  reader: CapturedSourceReader,
  action: () => T,
  buffers?: () => Iterable<SharedArrayBuffer>,
  known?: (file: string) => boolean,
): T {
  return readers.run({ read: reader, buffers, known }, action);
}

export function capturedSource(file: string): CapturedSource | undefined {
  return readers.getStore()?.read(file);
}

export function withoutCapturedSources<T>(action: () => T): T {
  return readers.exit(action);
}

export function capturedSourceBuffers(): Iterable<SharedArrayBuffer> {
  return readers.getStore()?.buffers?.() ?? [];
}

export function capturedSourceIdentity(): object | undefined {
  return readers.getStore();
}

export function capturedSourceState(file: string): {
  known: boolean;
  source?: CapturedSource;
} {
  const scope = readers.getStore();
  const source = scope?.read(file);

  return {
    source,
    known: source !== undefined || scope?.known?.(file) === true,
  };
}

/** Конфиги и отсутствующие кандидаты закреплены за тем же поколением, что исходники. */
export function capturedSystem(system: ts.System): ts.System {
  if (!readers.getStore()) return system;

  return {
    ...system,
    readFile(file, encoding) {
      const state = capturedSourceState(file);

      if (!state.known) return system.readFile(file, encoding);

      const source = state.source;

      return source
        ? typescriptText(
            Buffer.from(
              source.bytes.buffer,
              source.bytes.byteOffset,
              source.bytes.byteLength,
            ),
          )
        : undefined;
    },
    fileExists(file) {
      const state = capturedSourceState(file);

      return state.known ? state.source !== undefined : system.fileExists(file);
    },
  };
}
