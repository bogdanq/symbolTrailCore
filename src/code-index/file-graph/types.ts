/** Типы файлового графа. */
export type EdgeKind = "import" | "reexport";

/** Диапазон import-объявления: строки и столбцы с 1, конец не включён. */
export type ImportRange = {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
};

export type OutEdge = {
  to: string;
  kind: EdgeKind;
  specifiers: string[];
  /** Импорт ради выполнения файла, без обращения к его экспортам. */
  sideEffect?: true;
  importRange?: ImportRange;
  line?: number;
  /** 1-based строка имени во from, если она не строка statement */
  nameLine?: Record<string, number>;
  /** нет ключа = тот же корень, что у вершины */
  repo?: string;
};

export type InEdge = {
  from: string;
  kind: EdgeKind;
  specifiers: string[];
  /** Импорт ради выполнения файла, без обращения к его экспортам. */
  sideEffect?: true;
  importRange?: ImportRange;
  line?: number;
  /** 1-based строка имени во from, если она не строка statement */
  nameLine?: Record<string, number>;
  /** репо импортёра, если не тот же снимок */
  repo?: string;
};

/** L0: исходящее кросс-репо ребро (свёртка file-map `out` с `repo`). */
export type RepoEdge = {
  to: string;
  kind: EdgeKind;
  n: number;
};

export type IndexRoot = {
  name: string;
  path: string;
  pkg?: string;
  out?: RepoEdge[];
};

/** витрина: имя → файл объявления + строка имени */
export type ExportSite = {
  file: string;
  line: number;
  /** UTF-16 позиция исходного binding/объявления, сохраняемая через алиасы. */
  offset?: number;
};

export type FileTag = "prod" | "test";

export type Node = {
  id: string;
  absPath: string;
  /** нет ключа = prod. `test` — `*.test.*` / `*.spec.*` / сегмент `__tests__` */
  tag?: FileTag;
  /** кого файл импортирует */
  out: OutEdge[];
  /** кто импортирует из файла */
  in: InEdge[];
  exports: Record<string, ExportSite>;
};

/** Кандидат на чтение экспорта из результата загрузчика; координаты сырого AST. */
export type ImportLoaderResult = {
  start: number;
  end: number;
  name: string;
  factory: { name: string; start: number; member?: string };
  bindingEnd?: number;
};

export type RawImport = {
  source: string;
  specifiers: string[];
  kind: EdgeKind;
  loaderResult?: ImportLoaderResult;
  /** `import "./setup"` не импортирует имена из файла. */
  sideEffect?: true;
  importRange?: ImportRange;
  /** 1-based строка import/reexport в импортёре */
  line?: number;
  /** строка имени во from, если не строка statement (`{ a as b }` — строка `a`) */
  nameLine?: Record<string, number>;
};

export type ResolveFn = (
  importerDir: string,
  source: string,
  importerFile?: string,
) => string | null;
