import * as path from "node:path";
import { readFederationConfig } from "../../file-graph/repo/federation-config.ts";
import {
  snapshotName,
  type RootInput,
} from "../../file-graph/repo/repo-index.ts";
import { parseCatalog } from "../storage/index-meta-write.ts";

/** Фиксирует карту до сборки, чтобы граф и каталог использовали одни пути. */
export function discoverRootExposes(
  roots: RootInput[],
  previous: unknown,
  world: string,
): RootInput[] {
  const stored = parseCatalog(previous)?.db.find((item) => item.root === world);

  const byPath = new Map(
    stored?.roots.map((root) => [path.resolve(root.path), root]) ?? [],
  );

  return roots.map((root) => {
    if (root.exposes !== undefined) return root;

    const saved = byPath.get(path.resolve(root.path));

    if (saved?.exposes !== undefined) {
      const federationName = root.federationName ?? saved.federationName;

      return {
        ...root,
        exposes: saved.exposes,
        ...(federationName ? { federationName } : {}),
      };
    }

    const federation = readFederationConfig(root.path);

    if (!federation) return root;

    const federationName = root.federationName ?? federation.name;

    return {
      ...root,
      exposes: federation.exposes,
      ...(federationName !== snapshotName(root) ? { federationName } : {}),
    };
  });
}
