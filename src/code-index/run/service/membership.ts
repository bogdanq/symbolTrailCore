/** Watch публикует подтверждённый состав через того же единственного владельца. */
import { indexCatalogPath } from "../../../index-home.ts";
import { readJson, writeJson } from "../../../cli/io.ts";
import {
  indexDbPath,
  openIndex,
  removeUnselectedRepos,
} from "../../../sqlite/store.ts";
import { snapshotName } from "../../file-graph/repo/repo-index.ts";
import { writeWorld } from "../storage/index-meta-write.ts";
import type { IndexRequest } from "./types.ts";
import { catalogVersion } from "./catalog-version.ts";

export function publishMembership(request: IndexRequest): void {
  const {
    cwd,
    world,
    options: { dataDir, expectedCatalog },
  } = request;

  if (expectedCatalog !== catalogVersion(cwd, dataDir))
    throw new Error("Index catalog changed before membership publication");

  const catalog = indexCatalogPath(cwd, dataDir);
  const previous = readJson(catalog);

  const roots = request.roots.map((root) => ({
    ...root,
    name: snapshotName(root),
  }));

  const db = openIndex(
    indexDbPath(
      world,
      cwd,
      dataDir,
    ),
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

  if (expectedCatalog !== catalogVersion(cwd, dataDir))
    throw new Error("Index catalog changed during membership publication");

  writeJson(catalog, writeWorld(previous, { root: world, roots }));
}
