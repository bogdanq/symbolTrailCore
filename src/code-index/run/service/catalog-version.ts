/** Версия каталога доступна лёгкому клиенту без загрузки SQLite и TS. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export function catalogVersion(cwd: string): string {
  try {
    return createHash("sha256")
      .update(
        fs.readFileSync(path.resolve(cwd, ".SymbolTrail/index-roots.json")),
      )
      .digest("hex");
  }

  catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return "missing";

    throw error;
  }
}
