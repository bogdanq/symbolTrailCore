/** Конверт MCP. Точка: file + optional symbol/id/line/column. id только с file; локаль не экспорт. */
import type {
  CallBinding,
  Fact,
  FactRole,
  FactsMap,
  LibCard,
} from "../code-index/fact-graph";
import type { ChunkMap } from "../code-index/chunk";
import type { GitMap, IssueMap } from "../code-index/git";
import type { IndexRoot, Node } from "../code-index/file-graph";
import type { IndexDb } from "../sqlite/store";

export type { IndexRoot, RepoEdge } from "../code-index/file-graph";

export type { Chunk, ChunkMap } from "../code-index/chunk";
export type { GitCommit, GitMap, IssueMap } from "../code-index/git";

export type FileMap = Record<string, Node>;

export type Via =
  "import" | "calls" | "binds" | "references" | "return" | "use";

export type View =
  | "impact"
  | "file"
  | "depends"
  | "neighbors"
  | "find"
  | "import"
  | "unused"
  | "hierarchy";

export type PointQuery = {
  file?: string;
  symbol?: string;
  id?: string;
  line?: number;
  /** 1-based колонка с `line`: ближайший ident, если на строке несколько decl */
  column?: number;
  /** IndexRoot.name снимка; нет ключа = один корень / не задан */
  repo?: string;
};

export type WhyReason =
  "no-edge" | "no-name" | "cycle" | "no-issue" | "no-semantic";

export type Why = {
  reason: WhyReason;
};

/** Страница graph / search_calls. `summary` этот список не применяет. */
export type SiteExclude = "binding" | "type" | "import";

/** `format: "compact"`: файл, строка, роль, сниппет. `s` только с `include: ["snippet"]`. */
export type CompactSite = {
  f: string;
  l?: number;
  r: FactRole | "import";
  s?: string;
};

export type SearchRole = FactRole | "export" | "file" | "import";

export type SearchHit = Pick<
  Fact,
  "name_start" | "name_end" | "call_start" | "call_end" | "referenceKind"
> & {
  file: string;
  line: number;
  role: SearchRole;
  name: string;
  /** нет ключа, если чанк файла без decl */
  symbol?: string;
  snippet?: string;
  repo?: string;
  lib?: FactSite["lib"];
  targetCandidates?: FactSite["targetCandidates"];
  possibleUsageCount?: number;
};

export type SimilarHit = {
  file: string;
  symbol?: string;
  name: string;
  score: number;
  repo?: string;
};

export type SearchQuery = {
  name: string;
  file?: string;
  kind?: SearchRole;
  include?: string[];
  limit?: number;
  /** Смещение списка hits. Нет ключа — 0. `resolve({ name })` прокидывает сюда. */
  cursor?: number;
  query?: string;
  repo?: string;
};

/** Записанные `role: "call"`. Не search hits и не graph drill. */
export type SearchCallsQuery = {
  name: string;
  /** Длина `fact.args`. Нет ключа и `[]` — 0. Литерал `[]` в исходнике в массив не входит. */
  argsCount?: number;
  /** Точное `fact.object` / `site.object`, если задан. */
  object?: string;
  /** Точное `isNew`, если задан. Нет флага на факте — не `true`. */
  isNew?: boolean;
  file?: string;
  /** IndexRoot.name. Нет ключа — все снимки. */
  repo?: string;
  /** Нет ключа — `summary`. `compact` — страница `{ f, l?, r, s? }`. */
  format?: "summary" | "page" | "compact";
  /** `page` / `compact`: смещение до капа. Нет ключа, отрицательное и нецелое — 0. */
  cursor?: number;
  /** Нет ключа — кап 40. `summary` не режет. */
  limit?: number;
  /** Только страница, до капа. `summary` не режет. */
  exclude?: SiteExclude[];
  include?: string[];
};

/** Шина Point: не get_definition (`resolveQuery`). */
export type ResolvePointsQuery = {
  name?: string;
  issue?: string;
  sha?: string;
  q?: string;
  file?: string;
  line?: number;
  column?: number;
  include?: string[];
  limit?: number;
  /**
   * Смещение в список точек. Нет ключа, отрицательное и нецелое — 0.
   * Хвост несёт следующий `cursor`.
   */
  cursor?: number;
  repo?: string;
};

export type SearchEnvelope = {
  hits: SearchHit[];
  count: number;
  truncated?: boolean;
  /** Следующее смещение, если кап отрезал хвост. На хвосте ключа нет. */
  cursor?: number;
  why?: Why;
  near?: { file: string; name: string }[];
  error?: string;
};

export type IndexMeta = {
  root: string;
  at?: string;
  world?: string;
  version?: string;
  /** нет ключа, если один корень */
  roots?: IndexRoot[];
};

export type FactSite = {
  /** Точные диапазоны имён и вызовов, UTF-16; карточки сверяют их с исходником. */
  name_start?: number;
  name_end?: number;
  referenceKind?: Fact["referenceKind"];
  call_start?: number;
  call_end?: number;
  file: string;
  line?: number;
  role: FactRole | "import";
  /** Вид файлового ребра; reexport не является вызовом или runtime-целью. */
  importKind?: "reexport";
  /** Файловая зависимость ради выполнения модуля без использования его экспортов. */
  sideEffect?: true;
  name: string;
  symbol?: string;
  inFunction?: string;
  snippet?: string;
  origin?: { file: string; symbol?: string; repo?: string };
  originResolution?: Fact["originResolution"];
  binding?: CallBinding;
  likely?: "imported" | "this-class" | "any";
  parent?: string;
  access?: "read" | "write";
  /** call: имена идентификаторов-аргументов (`foo(a)` → `["a"]`) */
  args?: string[];
  /** call: приёмник (`obj.foo()` → `"obj"`, `obj.foo().foo2()` → `"obj.foo"`) */
  object?: string;
  /** call: `new C()` */
  isNew?: boolean;
  /** ref/call внутри значения JSX-атрибута */
  jsxAttr?: string;
  repo?: string;
  /** Источник call/ref/type вне снимка: пакет и имя. `i` снимается при подстановке карточки. */
  lib?: LibCard & { i?: number };
  targetCandidates?: {
    reason: NonNullable<Fact["targetCandidates"]>["reason"];
    complete: boolean;
    targets: (
      | Extract<
          NonNullable<Fact["targetCandidates"]>["targets"][number],
          { kind: "indexed" }
        >
      | { kind: "library"; lib: LibCard & { i?: number } }
    )[];
  };
};

export type FactPoint = {
  file: string;
  name: string;
  role: FactRole | "file";
  line: number;
  symbol?: string;
  signature?: string;
  /** `format: "boundary"`: хвост `): Type` после `)` списка параметров. Нет суффикса — ключа нет. */
  returnText?: string;
  span_start?: number;
  span_end?: number;
  snippet?: string;
  repo?: string;
};

export type GitCard = {
  sha?: string;
  author?: string;
  at?: string;
  message?: string;
  /**
   * working tree vs снимок. Dirty file — рядом с sha blame.
   * Blame пуст, decl_lines есть — только этот ключ, sha не выдумываем.
   */
  stale?: "working-tree";
};

export type FactsEnvelope = {
  of?: FactPoint;
  count: number;
  sites: FactSite[];
  callees?: FactSite[];
  hits?: SearchHit[];
  files?: string[];
  why?: Why;
  truncated?: boolean;
  /**
   * Следующее смещение в список после rank, type-drop и sitesFile.
   * Есть, когда кап отрезал хвост: `start + длина среза` до снятия ref.
   * На хвосте ключа нет.
   */
  cursor?: number;
  error?: string;
  near?: { file: string; name: string }[];
  git?: GitCard & { history?: GitCard[] };
  issue?: { id: string; title: string; status?: string; url?: string };
  similar?: SimilarHit[];
  /** unused: сайты (file+symbol) или число мёртвых decl (каталог) */
  counts?: { prod: number; test: number };
  /** `format: "summary"`: уникальные sites до среза 40 */
  total?: number;
  /** `format: "summary"`: по файлу, sort по `file`; `calls` — `role: "call"` */
  byFile?: { file: string; count: number; calls: number }[];
  /** `format: "skeleton"` + `view: "file"`: заголовки decl, без тела и без ref/call/type */
  decls?: { name: string; line: number; signature?: string }[];
  /**
   * `format: "metric"`: числа decl. Суммы этих чисел в конверте нет.
   * `sites` пустые. Не процент покрытия.
   */
  metric?: {
    /** внешние call-сайты (callers), включая файл `tag: "test"` */
    fanIn: number;
    /** `role: "call"` в теле: локальные и исходящие */
    fanOut: number;
    /** сколько fan-in call в файле `tag: "test"`. Ноль — нет test-call */
    testCall: number;
    /** сколько разных файлов у этих fan-in call, включая test */
    fragilityCallers: number;
  };
};

export type FactsQuery = PointQuery & {
  files?: string[];
  view?: View;
  via?: Via;
  include?: string[];
  limit?: number;
  cap?: number;
  countsOnly?: boolean;
  /** graph: `page` (дефолт), `summary`, `compact`, `skeleton`, `boundary` или `metric` */
  format?: "page" | "summary" | "compact" | "skeleton" | "boundary" | "metric";
  /**
   * Только страница, после `sitesFile`, до капа.
   * `binding` — `ref` и `access: "read"`. `type` / `import` — эта роль.
   * `summary` не режет `total` / `byFile`.
   */
  exclude?: SiteExclude[];
  /**
   * graph: срез списка view. view не меняет.
   * Нет ключа — страница как есть. `calls` — только call.
   * `outbound` — call с заданным `origin.file`, и этот файл не `of.file`
   * (нет `of` — достаточно `origin.file`).
   */
  filter?: "calls" | "outbound";
  /**
   * Страница: после rank и type-drop, до капа — sites с `file === sitesFile`.
   * Точку не меняет (`file`+`symbol`). `format: "summary"` не режет `total` / `byFile`.
   */
  sitesFile?: string;
  /**
   * Третий ключ rank внутри call, после внешнего и частоты `origin.symbol`, до исходного порядка.
   * Совпадение — `site.name` точно одна из строк. Нет ключа или пустой — ключ не применяется.
   * Не фильтр: ref с таким именем остаётся в хвосте. `format: "summary"` не ранжирует.
   */
  mention?: string[];
  /**
   * Смещение в список после rank, type-drop, sitesFile и exclude, до капа и до снятия ref.
   * Нет ключа — 0. Отрицательное и нецелое — 0.
   * Клиент сбрасывает в 0, когда меняются view, filter, sitesFile, file, symbol, mention, format или exclude.
   * Сервер смену ключа не видит.
   */
  cursor?: number;
  to?: PointQuery;
  query?: string;
};

/** Live MCP: открытая readonly база + имя строки repo. Тесты — без ключа. */
export type GraphSql = {
  db: IndexDb;
  repo: string;
};

export type GraphData = {
  fileMap: FileMap;
  factsMap: FactsMap;
  meta: IndexMeta;
  gitMap?: GitMap;
  issueMap?: IssueMap;
  chunkMap?: ChunkMap;
  /** Optional hints supplied by in-memory callers; live MCP does not scan the workspace. */
  dirtyFiles?: string[];
  /** name снимка; нет ключа при одном корне */
  repo?: string;
  /** карточки голых call вне снимка; подпись здесь, не на каждом факте */
  libs?: LibCard[];
  /**
   * Live: SQL-срезы (fact_* / edge_* / …). fileMap — скелет (file+edges+exports);
   * factsMap / gitMap / chunkMap пустые. Тесты graphFromMaps — ключа нет.
   */
  sql?: GraphSql;
};

/** Длина 1 — сегодняшний load (cwd дампы, без repo на graph). */
export type LoadedIndex = {
  meta: IndexMeta;
  graphs: GraphData[];
  /** Путь к index.sqlite: resolve({ q }) / similar — KNN в SQL. Нет ключа у graphFromMaps. */
  dbPath?: string;
  /** Открытый readonly handle (live loadIndex). Закрывается при смене mtime/WAL. */
  db?: IndexDb;
};

export type QuerySource = GraphData | LoadedIndex;

/** Fact + file id (+ repo при N≥2). */
export type DeclRow = { file: string; fact: Fact; repo?: string };

export const FACTS_CAP = 40;
export const FRAME_CAP = 20;

export function factsFail(
  error: string,
  extra: Partial<FactsEnvelope> = {},
): FactsEnvelope {
  return { count: 0, sites: [], error, ...extra };
}

export function factToSite(
  file: string,
  fact: Fact,
  role?: FactSite["role"],
  repo?: string,
): FactSite {
  const siteRole = role ?? fact.role;

  const site: FactSite = {
    file,
    line: fact.line,
    role: siteRole,
    name: fact.name,
  };

  if (fact.symbol) site.symbol = fact.symbol;

  if (fact.name_start != null) site.name_start = fact.name_start;

  if (fact.name_end != null) site.name_end = fact.name_end;

  if (fact.referenceKind) site.referenceKind = fact.referenceKind;

  if (siteRole === "call") {
    if (fact.call_start != null) site.call_start = fact.call_start;

    if (fact.call_end != null) site.call_end = fact.call_end;
  }

  if (fact.inFunction) site.inFunction = fact.inFunction;

  if (fact.origin) site.origin = fact.origin;

  if (fact.originResolution) site.originResolution = fact.originResolution;

  if (fact.targetCandidates) site.targetCandidates = fact.targetCandidates;

  if (fact.binding) site.binding = fact.binding;

  if (fact.likely) site.likely = fact.likely;

  if (fact.parent) site.parent = fact.parent;

  if (fact.access) site.access = fact.access;

  if (siteRole === "call" && fact.args?.length) site.args = fact.args;

  if (siteRole === "call" && fact.object) site.object = fact.object;

  if (siteRole === "call" && fact.isNew) site.isNew = true;

  if (fact.jsxAttr && (siteRole === "ref" || siteRole === "call"))
    site.jsxAttr = fact.jsxAttr;

  if (fact.lib) {
    site.lib = { pkg: fact.lib.pkg, name: fact.lib.name };

    if (fact.lib.i != null) site.lib.i = fact.lib.i;
  }

  if (repo) site.repo = repo;

  return site;
}

export function factSiteKey(s: {
  file: string;
  line?: number;
  role: string;
  importKind?: string;
  name: string;
  repo?: string;
  name_start?: number;
  call_start?: number;
  referenceKind?: Fact["referenceKind"];
}): string {
  return [
    s.repo ?? "",
    s.file,
    s.line ?? "",
    s.role,
    s.importKind ?? "",
    s.name,
    s.referenceKind ?? "",
    s.name_start ?? "",
    s.call_start ?? "",
  ].join("|");
}

/** Идентичность поисковой точки сохраняет диапазон вызова и точный symbol decl. */
export function searchHitKey(hit: SearchHit): string {
  return JSON.stringify([factSiteKey(hit), hit.symbol]);
}

/** Impact: origin.symbol уже совпал. Однокорневый: всех repo нет → true. */
export function originRepoJoin(
  originRepo: string | undefined,
  siteRepo: string | undefined,
  ofRepo: string | undefined,
): boolean {
  return (originRepo ?? siteRepo ?? ofRepo) === ofRepo;
}
