/** Watch публикует подтверждённый состав через того же единственного владельца. */
import path from "node:path";
import { readJson, writeJson } from "../../../cli/io.ts";
import {
  indexDbRelative,
  openIndex,
  removeUnselectedRepos,
} from "../../../sqlite/store.ts";
import { snapshotName } from "../../file-graph/repo/repo-index.ts";
import { INDEX_ROOTS_FILE, writeWorld } from "../storage/index-meta-write.ts";
import type { IndexRequest } from "./types.ts";
import { catalogVersion } from "./catalog-version.ts";

export function publishMembership(request: IndexRequest): void {
  if (request.options.expectedCatalog !== catalogVersion(request.cwd))
    throw new Error("Index catalog changed before membership publication");

  const catalog = path.resolve(request.cwd, INDEX_ROOTS_FILE);
  const previous = readJson(catalog);

  const roots = request.roots.map((root) => ({
    ...root,
    name: snapshotName(root),
  }));

  const db = openIndex(
    path.resolve(request.cwd, indexDbRelative(request.world)),
  );

  try {
    removeUnselectedRepos(
      db,
      roots.map((root) => root.name),
    );
  }

  finally {
    db.close();
  }

  if (request.options.expectedCatalog !== catalogVersion(request.cwd))
    throw new Error("Index catalog changed during membership publication");

  writeJson(catalog, writeWorld(previous, { root: request.world, roots }));
}
