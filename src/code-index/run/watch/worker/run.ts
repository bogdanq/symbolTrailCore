import { cliWriteLifecycle } from "../../../../cli/shutdown.ts";
import { cliIndexOptions } from "../../../../cli/args.ts";
import * as fs from "node:fs";
import { runIndex } from "../../pipeline/index.ts";
import type { IndexerMessage } from "./protocol.ts";

export async function runIndexerBuild(message: IndexerMessage): Promise<void> {
  const { run, rebuild, changedPaths } = message;

  for (const root of run.roots) {
    if (!fs.statSync(root.path).isDirectory()) {
      throw new Error(`watch: root is not a directory: ${root.path}`);
    }
  }

  // Каталог обновляет watcher: старая сборка не должна перезаписать новые корни.
  await runIndex(
    run.roots,
    run.world,
    {
      ...cliIndexOptions(),
      writeLifecycle: cliWriteLifecycle,
      writeCatalog: false,
      rebuild,
      changedPaths,
      pruneRepos: false,
    },
  );
}

export function disconnectWorker(): void {
  process.removeAllListeners("disconnect");
  process.disconnect?.();
}
