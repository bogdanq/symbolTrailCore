/** Запуск общего конвейера parse → Git blame → TS resolve → SQLite. */
import * as path from "path";
import { fileURLToPath } from "url";
import { collectRun } from "./cli/args.ts";
import { installShutdown } from "./cli/shutdown.ts";
import {
  createIndexRequest,
  index,
  closeIndexService,
} from "./code-index/run/service/index.ts";

export { persistRoot } from "./code-index/run/pipeline/index.ts";
export type { PersistRootResult } from "./code-index/run/pipeline/index.ts";

const isMain =
  process.argv[1] != null &&
  path.resolve(process.argv[1]) ===
    // @ts-ignore — настройки CommonJS, выполнение через ESM/tsx.
    path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  installShutdown();
  const run = collectRun();

  if (run.roots.length < 1) throw new Error("filegraph: no root");

  void index(createIndexRequest(run.roots, run.world), { retainWarm: false })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    })
    .finally(closeIndexService);
}
