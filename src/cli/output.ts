/** Вывод текущего конвейера отделён от наблюдателя watch и глобальных потоков процесса. */
import { AsyncLocalStorage } from "node:async_hooks";
import { format } from "node:util";

export type OutputChunk = { stream: "stdout" | "stderr"; text: string };

const sinks = new AsyncLocalStorage<(chunk: OutputChunk) => void>();

export function withOutputSink<T>(
  sink: (chunk: OutputChunk) => void,
  run: () => T,
): T {
  return sinks.run(sink, run);
}

export function writeOutput(stream: OutputChunk["stream"], text: string): void {
  const sink = sinks.getStore();

  if (sink) sink({ stream, text });

  else process[stream].write(text);
}

export function logOutput(...values: unknown[]): void {
  const sink = sinks.getStore();

  if (sink) sink({ stream: "stdout", text: `${format(...values)}\n` });

  else console.log(...values);
}
