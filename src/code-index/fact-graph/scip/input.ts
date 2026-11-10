/** Чтение и проверка внешнего SCIP JSON до сопоставления с индексом. */
import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";

const occurrence = z.object({
  range: z.array(z.number().int().nonnegative()).optional(),
  symbol: z.string().optional(),
  symbol_roles: z.number().int().nonnegative().optional(),
  symbolRoles: z.number().int().nonnegative().optional(),
});

const scipJson = z.object({
  documents: z
    .array(
      z.object({
        relative_path: z.string().optional(),
        relativePath: z.string().optional(),
        occurrences: z.array(occurrence).optional(),
      }),
    )
    .optional(),
});

export type ScipJson = z.infer<typeof scipJson>;
export type ScipDocument = NonNullable<ScipJson["documents"]>[number];
export type ScipOccurrence = z.infer<typeof occurrence>;

export const SCIP_DEF = 1;

export class ScipInputError extends Error {
  readonly cause: unknown;

  constructor(file: string, cause: unknown) {
    super(`Cannot read SCIP index: ${file}`);
    this.name = "ScipInputError";
    this.cause = cause;
  }
}

export function loadScipFile(root: string): ScipJson | undefined {
  for (const name of ["index.scip.json", "scip.json"]) {
    const full = path.join(root, name);

    try {
      const input: unknown = JSON.parse(fs.readFileSync(full, "utf8"));

      return scipJson.parse(input);
    }

    catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ENOTDIR")
      )
        continue;

      throw new ScipInputError(full, error);
    }
  }

  return undefined;
}
