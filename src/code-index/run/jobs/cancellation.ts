/** Отмена одного конвейера не влияет на другие запросы общего владельца. */
import { AsyncLocalStorage } from "node:async_hooks";

const signals = new AsyncLocalStorage<AbortSignal | undefined>();

export function withRunSignal<T>(
  signal: AbortSignal | undefined,
  run: () => T,
): T {
  return signals.run(signal, run);
}

export function runSignal(): AbortSignal | undefined {
  return signals.getStore();
}
