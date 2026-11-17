/** Watch подписывается на общий job и снимает только собственную подписку при stop. */
import type { IndexRun } from "../../../../cli/args.ts";
import { createIndexRequest, index } from "../../service/client.ts";

export function createServiceIndexer(
  settings: { blame: boolean; vectors: boolean } = {
    blame: false,
    vectors: false,
  },
) {
  let active: AbortController | undefined;

  return {
    async run(
      selected: IndexRun,
      rebuild: boolean,
      changedPaths: string[],
      stopping: () => boolean,
    ): Promise<void> {
      if (active) throw new Error("Watch already has an active index request");

      const controller = new AbortController();
      active = controller;

      try {
        await index(
          createIndexRequest(
            selected.roots,
            selected.world,
            {
              ...settings,
              writeCatalog: false,
              pruneRepos: false,
              rebuild,
              changedPaths,
            },
          ),
          { signal: controller.signal },
        );
      }

      catch (error) {
        if (!stopping()) throw error;
      }

      finally {
        if (active === controller) active = undefined;
      }
    },
    stop(_timeoutMs: number): () => void {
      active?.abort();

      return () => {};
    },
  };
}
