/** Кап параллелизма filegraph и очередь задач. */

import { AsyncLocalStorage } from "node:async_hooks";
import os from "os";

const budgets = new AsyncLocalStorage<number>();

/** Бюджет принадлежит асинхронному запуску; вложенный scope не расширяет лимит. */
export function withJobBudget<T>(limit: number, action: () => T): T {
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new RangeError("Job budget must be a positive integer");

  return budgets.run(limitJobCount(limit), action);
}

/** Применяет только scoped-лимит, сохраняя прежние переопределения вне него. */
export function limitJobCount(requested: number): number {
  return Math.min(requested, budgets.getStore() ?? requested);
}

export function jobCap(): number {
  const raw = process.env.FILEGRAPH_JOBS?.trim();
  const n = raw ? Number(raw) : Math.max(1, os.availableParallelism());

  if (!Number.isFinite(n) || n < 1) return 1;

  return limitJobCount(Math.floor(n));
}

/** argv для воркера: загрузчик tsx без флагов `node --test` и их значений. */
export function workerExecArgv(): string[] {
  const out: string[] = [];
  const argv = process.execArgv;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;

    if (arg === "--test" || arg.startsWith("--test-")) {
      const next = argv[i + 1];

      if (!arg.includes("=") && next && !next.startsWith("-")) i += 1;

      continue;
    }

    out.push(arg);
  }

  // @ts-ignore — настройки CommonJS, выполнение через ESM.
  const packaged = import.meta.url.endsWith(".mjs");

  if (packaged || out.some((arg) => arg.includes("tsx"))) return out;

  // Абсолютный загрузчик нужен службе, чей cwd не совпадает с каталогом клиента.
  // @ts-ignore tsx исполняет исходник как ESM при общем tsconfig CommonJS.
  const loader = import.meta.resolve("tsx");

  return ["--import", loader, ...out];
}

/** При ошибке останавливает очередь и дожидается уже начатых задач. */
export async function mapPool<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const ret = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  let failure: unknown;
  const workers = Math.max(1, Math.min(limit, items.length || 1));

  async function worker() {
    while (!failed) {
      const index = next;
      next += 1;

      if (index >= items.length) return;

      const item = items[index];

      try {
        ret[index] = await fn(item, index);
      }

      catch (error) {
        if (!failed) failure = error;

        failed = true;
      }
    }
  }

  await Promise.all(
    Array.from({ length: items.length === 0 ? 0 : workers }, () => worker()),
  );

  if (failed) throw failure;

  return ret;
}
