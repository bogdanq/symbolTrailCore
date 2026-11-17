/** Запуск общего конвейера parse → Git blame → TS resolve → SQLite. */
import * as path from "path";
import { fileURLToPath } from "url";
import { collectRun, cliIndexOptions } from "./cli/args.ts";
import { installShutdown, cliWriteLifecycle } from "./cli/shutdown.ts";
import {
  createIndexRequest,
  createIndexService,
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

  const service = createIndexService({
    retainWarm: false,
    writeLifecycle: cliWriteLifecycle,
  });

  void service
    .index(
      createIndexRequest(
        run.roots,
        run.world,
        cliIndexOptions(),
      ),
    )
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    })
    .finally(() => service.close());
}
