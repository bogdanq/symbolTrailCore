import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import type { ExportSite } from "../../../../code-index/file-graph/index.ts";
import type { FactSite, SearchHit } from "../../../types.ts";
import type { ResolvedFile } from "../../shared.ts";

export const DEAD_KIND = {
  declaration: "decl",
  import: "import",
  export: "export",
  file: "file",
} as const;

export const DEAD_REASON = {
  noUsages: "no-usages",
  unusedBinding: "unused-binding",
  unusedExport: "unused-export",
  noImporters: "no-importers",
  testOnly: "test-only",
} as const;

export const DEAD_UNCERTAINTY = {
  entryPoint: "entry-point",
  exportResolution: "export-resolution",
} as const;

type DeadClassification =
  | {
      role: typeof DEAD_KIND.declaration;
      reason: typeof DEAD_REASON.noUsages;
      uncertainty?: never;
    }
  | {
      role: typeof DEAD_KIND.import;
      reason: typeof DEAD_REASON.unusedBinding;
      uncertainty?: never;
    }
  | {
      role: typeof DEAD_KIND.export;
      reason: typeof DEAD_REASON.unusedExport | typeof DEAD_REASON.testOnly;
      uncertainty?: typeof DEAD_UNCERTAINTY.exportResolution;
    }
  | {
      role: typeof DEAD_KIND.file;
      reason: typeof DEAD_REASON.noImporters | typeof DEAD_REASON.testOnly;
      uncertainty: typeof DEAD_UNCERTAINTY.entryPoint;
    };

export type DeadHit = Omit<SearchHit, "role"> & DeadClassification;

export type PreparedExport = {
  name: string;
  site: ExportSite;
  declaration: Fact | undefined;
  consumers: FactSite[];
};

export type PreparedDeadModule = ResolvedFile & {
  declarations: Fact[];
  imported: boolean;
  exports: PreparedExport[];
};
