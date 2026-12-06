import path from "node:path";

export function indexHome(cwd = process.cwd(), dataDir?: string): string {
  return path.resolve(
    cwd,
    dataDir ?? (process.env.SYMBOLTRAIL_HOME?.trim() || ".SymbolTrail"),
  );
}

export function indexCatalogPath(cwd?: string, dataDir?: string): string {
  return path.join(indexHome(cwd, dataDir), "index-roots.json");
}
