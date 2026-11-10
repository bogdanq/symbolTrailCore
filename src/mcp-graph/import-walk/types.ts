import type { ExportSite } from "../../code-index/file-graph";

export type ExportMatcher = (site: ExportSite, name: string) => boolean;

export type ImportConsumer = {
  file: string;
  specifiers: string[];
  /** Импорт выполняет модуль и не использует его экспортируемые имена. */
  sideEffect?: true;
  line?: number;
  /** Строка имени specifier, если она не совпадает со строкой statement. */
  nameLine?: Record<string, number>;
  repo?: string;
};
