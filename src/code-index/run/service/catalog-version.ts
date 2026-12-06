/** Версия каталога доступна лёгкому клиенту без загрузки SQLite и TS. */
import fs from "node:fs";
import { createHash } from "node:crypto";
import { indexCatalogPath } from "../../../index-home.ts";

export function catalogVersion(cwd: string, dataDir?: string): string {
  try {
    return createHash("sha256")
      .update(fs.readFileSync(indexCatalogPath(cwd, dataDir)))
      .digest("hex");
  }

  catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return "missing";

    throw error;
  }
}
