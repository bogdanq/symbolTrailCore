/** Привязки импортов и неподтверждённые цели результатов загрузчиков. */
import type { Fact } from "../model/types.ts";
import type { ImportLoaderResult } from "../../file-graph/types.ts";

export type ImportOrigin = {
  to: string;
  importedName: string;
  repo?: string;
  reference?: ImportLoaderResult;
  /** Цель до подтверждения import-binding обёртки существующим TS-resolver. */
  pending?: Pick<Fact, "origin" | "originResolution" | "likely">;
};

export type ImportOriginsByFile = ReadonlyMap<
  string,
  ReadonlyMap<string, ImportOrigin>
>;
