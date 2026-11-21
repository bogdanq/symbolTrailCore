export type FileExport = {
  name: string;
  file: string;
  line: number;
};

export type ExportRefRole = "call" | "read" | "write" | "type" | "import";

export type ExportRef = {
  repo: string;
  file: string;
  line: number;
  role: ExportRefRole;
};
