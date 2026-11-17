import type { ParsedFile } from "../lang/parsed-file.ts";
import type { ImportTargets } from "./import-targets.ts";

/** Контекст одного построения передаётся вместе с графом и переживает копирование карт. */
export type FileGraphContext = {
  parsed?: Map<string, ParsedFile>;
  resolutionFiles?: ReadonlySet<string>;
  resolvedImports?: ImportTargets;
};
