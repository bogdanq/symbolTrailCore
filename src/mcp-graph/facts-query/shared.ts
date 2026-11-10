/** FactsMap / SQL access, envelope, test-tag. Не точка и не usedBy. */
import { matchLibCard } from "../../code-index/fact-graph/index";
import type { Fact } from "../../code-index/fact-graph/index";
import type { Chunk } from "../../code-index/chunk";
import { asIndex, graphsForRepo } from "../load";
import { attachFactSnippets } from "../snippet";
import { fileNear, resolveFileId } from "../point";
import {
  allFacts as storeAllFacts,
  declsNamed as storeDeclsNamed,
  factsOf as storeFactsOf,
  nameForSymbol,
} from "../store";
import {
  FACTS_CAP,
  factSiteKey,
  factsFail,
  type DeclRow,
  type CompactSite,
  type FactPoint,
  type FactSite,
  type FactsEnvelope,
  type FactsQuery,
  type GraphData,
  type LoadedIndex,
  type QuerySource,
  type SearchEnvelope,
  type SearchHit,
  type SiteExclude,
} from "../types";

export type { DeclRow };

export function factsOf(graph: GraphData, fileId: string): Fact[] {
  return storeFactsOf(graph, fileId);
}

export function allFacts(graph: GraphData): DeclRow[] {
  return storeAllFacts(graph);
}

export function declsNamed(
  graph: GraphData,
  name: string,
  fileId?: string,
  line?: number,
): DeclRow[] {
  return storeDeclsNamed(
    graph,
    name,
    fileId,
    line,
  );
}

export function isCallableDecl(fact: Fact): boolean {
  return (
    fact.declKind === "function" ||
    fact.declKind === "class" ||
    fact.declKind === "method"
  );
}

export function capSites(
  sites: FactSite[],
  cap: number,
): { sites: FactSite[]; truncated: boolean } {
  const seen = new Set<string>();
  const out: FactSite[] = [];

  for (const s of sites) {
    const k = factSiteKey(s);

    if (seen.has(k)) continue;

    seen.add(k);
    out.push(s);

    if (out.length >= cap) return { sites: out, truncated: true };
  }

  return { sites: out, truncated: false };
}

function findGraphByRepo(
  graphs: GraphData[],
  repo: string,
): GraphData | undefined {
  return (
    graphs.find((g) => g.repo === repo) ??
    graphs.find((g) => !g.repo && g.sql?.repo === repo)
  );
}

export function graphForRow(
  index: LoadedIndex,
  row: { file: string; repo?: string },
): GraphData {
  if (row.repo) {
    const hit = findGraphByRepo(index.graphs, row.repo);

    if (hit) return hit;
  }

  if (index.graphs.length === 1) return index.graphs[0]!;

  const hits = index.graphs.filter((g) => g.fileMap[row.file]);

  if (hits.length === 1) return hits[0]!;

  return index.graphs[0]!;
}

/** Git/similar: снимок `of.repo`, иначе `graphs[0]`. */
export function graphForRepo(index: LoadedIndex, repo?: string): GraphData {
  if (repo) {
    const hit = findGraphByRepo(index.graphs, repo);

    if (hit) return hit;
  }

  return index.graphs[0]!;
}

export function queryCap(
  q: { limit?: number; cap?: number },
  fallback = FACTS_CAP,
): number {
  return q.limit ?? q.cap ?? fallback;
}

export function hitFromFact(
  file: string,
  fact: Pick<
    SearchHit,
    | "line"
    | "role"
    | "name"
    | "symbol"
    | "name_start"
    | "name_end"
    | "call_start"
    | "call_end"
    | "referenceKind"
    | "lib"
    | "targetCandidates"
  >,
  repo?: string,
): SearchHit {
  const hit: SearchHit = {
    file,
    line: fact.line,
    role: fact.role,
    name: fact.name,
  };

  if (fact.symbol) hit.symbol = fact.symbol;

  if (fact.lib) hit.lib = { ...fact.lib };

  if (fact.targetCandidates) hit.targetCandidates = fact.targetCandidates;

  if (fact.referenceKind) hit.referenceKind = fact.referenceKind;

  for (const key of [
    "name_start",
    "name_end",
    "call_start",
    "call_end",
  ] as const) {
    if (fact[key] != null) hit[key] = fact[key];
  }

  return stampRepo(hit, repo);
}

export { graphsForRepo };

export function attachSnippetsIndex(
  src: QuerySource,
  rows: { file: string; line?: number; snippet?: string; repo?: string }[],
  include?: string[],
): void {
  if (!include?.includes("snippet")) return;

  const index = asIndex(src);
  const groups = new Map<GraphData, typeof rows>();

  for (const row of rows) {
    const graph = graphForRow(index, row);
    const slice = groups.get(graph);

    if (slice) slice.push(row);

    else groups.set(graph, [row]);
  }

  for (const [graph, slice] of groups)
    attachFactSnippets(
      slice,
      graph.fileMap,
      include,
    );
}

export function pointFromFact(
  file: string,
  fact: Fact,
  repo?: string,
): FactPoint {
  const of: FactPoint = {
    file,
    name: fact.name,
    role: fact.role,
    line: fact.line,
  };

  if (fact.symbol) of.symbol = fact.symbol;

  if (fact.signature) of.signature = fact.signature;

  if (fact.span_start != null) of.span_start = fact.span_start;

  if (fact.span_end != null) of.span_end = fact.span_end;

  if (repo) of.repo = repo;

  return of;
}

export function isTestFile(graph: GraphData, fileId: string): boolean {
  return graph.fileMap[fileId]?.tag === "test";
}

export function wantTestSites(q: { include?: string[] }): boolean {
  return q.include?.includes("test") === true;
}

export function filterTestFiles<T extends { file: string; repo?: string }>(
  src: QuerySource,
  q: { include?: string[] },
  rows: T[],
): T[] {
  if (wantTestSites(q)) return rows;

  const index = asIndex(src);

  return rows.filter((row) => !isTestFile(graphForRow(index, row), row.file));
}

export function usageCounts(
  src: QuerySource,
  sites: FactSite[],
): { prod: number; test: number } {
  const index = asIndex(src);
  let prod = 0;
  let test = 0;

  for (const s of sites) {
    if (isTestFile(graphForRow(index, s), s.file)) test += 1;

    else prod += 1;
  }

  return { prod, test };
}

export type ResolvedFile = { id: string; graph: GraphData };

export function queryFileIds(
  src: QuerySource,
  q: FactsQuery,
): { files: ResolvedFile[] } | { error: FactsEnvelope } {
  const index = asIndex(src);
  const graphs = q.repo ? [graphForRepo(index, q.repo)] : index.graphs;
  const wanted = q.files?.length ? q.files : q.file ? [q.file] : [];

  if (wanted.length) {
    const found: ResolvedFile[] = [];

    for (const f of wanted) {
      for (const graph of graphs) {
        const id = resolveFileId(graph.fileMap, f);

        if (id && !found.some((r) => r.id === id && r.graph === graph)) {
          found.push({ id, graph });
        }
      }
    }

    if (!found.length) {
      const first = wanted[0] ?? "";

      const near = graphs
        .flatMap((g) => fileNear(g.fileMap, first))
        .slice(0, 5);

      return { error: factsFail(`Файл не найден: ${first}`, { near }) };
    }

    return { files: found };
  }

  const graph = graphForRepo(index, q.repo);

  return {
    files: Object.keys(graph.fileMap)
      .sort()
      .map((id) => ({ id, graph })),
  };
}

export function fileListFields(
  rows: { file: string }[],
  truncated: boolean,
): { files?: string[]; truncated?: true } {
  const files = [...new Set(rows.map((row) => row.file))].sort();

  return {
    ...(files.length ? { files } : {}),
    ...(truncated ? { truncated: true } : {}),
  };
}

export function attachLib(
  src: QuerySource,
  sites: {
    file: string;
    repo?: string;
    lib?: FactSite["lib"];
    targetCandidates?: FactSite["targetCandidates"];
  }[],
) {
  const graphs = asIndex(src).graphs;

  for (const site of sites) {
    const graph = graphOfSite(graphs, site);

    if (site.targetCandidates) {
      site.targetCandidates = {
        ...site.targetCandidates,
        targets: site.targetCandidates.targets.map((target) =>
          target.kind === "library"
            ? {
                kind: "library",
                lib: { ...(libCardFor(graph, target.lib) ?? target.lib) },
              }
            : { ...target },
        ),
      };
    }

    if (!site.lib) continue;

    const card = libCardFor(graph, site.lib);
    const metadata: FactSite["lib"] = { ...(card ?? site.lib) };
    delete metadata.i;

    site.lib = metadata;
  }
}

function graphOfSite(
  graphs: GraphData[],
  site: Pick<FactSite, "file" | "repo">,
): GraphData | undefined {
  if (site.repo) {
    const hit = findGraphByRepo(graphs, site.repo);

    if (hit) return hit;
  }

  if (graphs.length === 1) return graphs[0];

  return graphs.find((g) => g.factsMap[site.file] || g.fileMap[site.file]);
}

function libCardFor(
  graph: GraphData | undefined,
  lib: { pkg: string; name: string; i?: number },
) {
  return matchLibCard(graph?.libs ?? [], lib);
}

/** Внешний call. Нет `of` — ключ ложен у каждого сайта. */
function callIsExternal(
  q: FactsQuery,
  of: FactPoint | undefined,
  site: FactSite,
): boolean {
  if (!of) return false;

  if (q.view === "depends")
    return site.origin?.file != null && site.origin.file !== of.file;

  return site.file !== of.file;
}

/** Call списка view до filter. Ключ — `origin.symbol`, как у rank. */
function callSymbolFreq(raw: FactSite[]): Map<string | undefined, number> {
  const freq = new Map<string | undefined, number>();

  for (const site of raw) {
    if (site.role !== "call") continue;

    const key = site.origin?.symbol;
    freq.set(key, (freq.get(key) ?? 0) + 1);
  }

  return freq;
}

/**
 * Срез списка view после частоты и до rank. view не меняет.
 * Нет ключа — тот же список. `calls` — только call.
 * `outbound` — call с заданным `origin.file`, и этот файл не `of.file`
 * (нет `of` — достаточно `origin.file`). Нет `origin.file` — не outbound.
 */
function sliceByFilter(
  q: FactsQuery,
  of: FactPoint | undefined,
  raw: FactSite[],
): FactSite[] {
  if (q.filter === "calls") return raw.filter((site) => site.role === "call");

  if (q.filter === "outbound") {
    return raw.filter((site) => {
      if (site.role !== "call") return false;

      const originFile = site.origin?.file;

      if (originFile == null) return false;

      if (!of) return true;

      return originFile !== of.file;
    });
  }

  return raw;
}

/** `site.name` точно из списка. Нет ключа или пустой — ни один call не выделен. */
function callNameMentioned(
  mention: string[] | undefined,
  name: string,
): boolean {
  if (!mention?.length) return false;

  return mention.includes(name);
}

/**
 * Перед капом, только страница. `call` раньше хвоста (хвост не сортируется).
 * Внутри call: внешний, затем чаще тот же `origin.symbol` по call до filter,
 * затем `mention` (`site.name` точно из списка), затем исходный порядок.
 */
function rankPage(
  q: FactsQuery,
  of: FactPoint | undefined,
  raw: FactSite[],
  freq: Map<string | undefined, number>,
): FactSite[] {
  const calls: FactSite[] = [];
  const tail: FactSite[] = [];

  for (const site of raw) {
    if (site.role !== "call") {
      tail.push(site);
      continue;
    }

    calls.push(site);
  }

  const indexed = calls.map((site, index) => ({ site, index }));

  indexed.sort((a, b) => {
    const ext =
      Number(
        callIsExternal(
          q,
          of,
          b.site,
        ),
      ) -
      Number(
        callIsExternal(
          q,
          of,
          a.site,
        ),
      );

    if (ext !== 0) return ext;

    const byFreq =
      (freq.get(b.site.origin?.symbol) ?? 0) -
      (freq.get(a.site.origin?.symbol) ?? 0);

    if (byFreq !== 0) return byFreq;

    const byMention =
      Number(callNameMentioned(q.mention, b.site.name)) -
      Number(callNameMentioned(q.mention, a.site.name));

    if (byMention !== 0) return byMention;

    return a.index - b.index;
  });

  const ranked: FactSite[] = [];

  for (const row of indexed) ranked.push(row.site);

  for (const site of tail) ranked.push(site);

  return ranked;
}

const IDENT_CHAR = /[A-Za-z0-9_$]/;

function isIdentChar(ch: string | undefined): boolean {
  return ch != null && IDENT_CHAR.test(ch);
}

/** Имя — отдельный идентификатор в signature, не кусок более длинного (`a` внутри `FileMap`). */
function signatureHasIdent(signature: string, name: string): boolean {
  if (name.length === 0) return false;

  let from = 0;

  while (from <= signature.length - name.length) {
    const at = signature.indexOf(name, from);

    if (at < 0) return false;

    const before = at === 0 ? undefined : signature[at - 1];
    const after = signature[at + name.length];

    if (!isIdentChar(before) && !isIdentChar(after)) return true;

    from = at + 1;
  }

  return false;
}

/**
 * После `sitesFile`, до капа. Нет ключа — тот же список.
 * `binding` — `ref` и `access: "read"`. `type` / `import` — эта роль.
 */
export function excludeSites(
  exclude: SiteExclude[] | undefined,
  sites: FactSite[],
): FactSite[] {
  if (!exclude?.length) return sites;

  return sites.filter((site) => {
    for (const kind of exclude) {
      if (kind === "binding" && site.role === "ref" && site.access === "read")
        return false;

      if (kind === "type" && site.role === "type") return false;

      if (kind === "import" && site.role === "import") return false;
    }

    return true;
  });
}

/** `format: "compact"` после сниппетов. `s` есть только если сниппет уже приклеен. */
export function toCompactSites(sites: FactSite[]): CompactSite[] {
  return sites.map((site) => {
    const row: CompactSite = { f: site.file, r: site.role };

    if (site.line != null) row.l = site.line;

    if (site.snippet != null) row.s = site.snippet;

    return row;
  });
}

/**
 * После rank и type-drop, до капа. Нет ключа — тот же список.
 * Кап потом режет уже этот файл, не страницу всех файлов.
 */
function cutSitesFile(
  sitesFile: string | undefined,
  sites: FactSite[],
): FactSite[] {
  if (sitesFile == null) return sites;

  return sites.filter((site) => site.file === sitesFile);
}

/**
 * До капа, только страница. type-токен `of.signature` не занимает слот, если это не `of.name`.
 * Имя decl — заголовок (`type Foo =`), не дубль параметра. Нет signature — ничего.
 */
function dropSignatureTypeSites(
  of: FactPoint | undefined,
  sites: FactSite[],
): FactSite[] {
  if (!of?.signature) return sites;

  const { signature, name } = of;

  return sites.filter(
    (site) =>
      site.role !== "type" ||
      site.name === name ||
      !signatureHasIdent(signature, site.name),
  );
}

function argCoverKey(site: FactSite, name: string): string {
  return `${site.repo ?? ""}\0${site.file}\0${site.line}\0${name}`;
}

/**
 * После сниппетов, только возвращённая страница.
 * ref значения на строке call, если имя есть в `args` этого call. Ключи свойств сохраняются.
 * Call за капом не смотрим. Кап не доливается.
 */
function dropArgRefSites(sites: FactSite[]): FactSite[] {
  const covered = new Set<string>();

  for (const site of sites) {
    if (site.role !== "call" || site.line == null || !site.args?.length)
      continue;

    for (const name of site.args) {
      if (name) covered.add(argCoverKey(site, name));
    }
  }

  if (covered.size === 0) return sites;

  return sites.filter((site) => {
    if (
      site.role !== "ref" ||
      site.line == null ||
      site.referenceKind === "property-key"
    )
      return true;

    return !covered.has(argCoverKey(site, site.name));
  });
}

/** Уникальные sites тем же ключом, что `capSites`, до среза. */
function summaryEnvelope(
  of: FactPoint | undefined,
  raw: FactSite[],
): FactsEnvelope {
  const seen = new Set<string>();

  const byFile = new Map<
    string,
    { file: string; count: number; calls: number }
  >();

  for (const s of raw) {
    const k = factSiteKey(s);

    if (seen.has(k)) continue;

    seen.add(k);
    let row = byFile.get(s.file);

    if (!row) {
      row = { file: s.file, count: 0, calls: 0 };
      byFile.set(s.file, row);
    }

    row.count += 1;

    if (s.role === "call") row.calls += 1;
  }

  const rows = [...byFile.values()].sort((a, b) =>
    a.file < b.file ? -1 : a.file > b.file ? 1 : 0,
  );

  const total = seen.size;

  return {
    ...(of ? { of } : {}),
    count: total,
    total,
    sites: [],
    byFile: rows,
  };
}

/** Смещение страницы. Нет ключа, отрицательное и нецелое — 0. */
export function pageStart(cursor: number | undefined): number {
  if (cursor == null || !Number.isInteger(cursor) || cursor < 0) return 0;

  return cursor;
}

export function finish(
  src: QuerySource,
  q: FactsQuery,
  of: FactPoint | undefined,
  raw: FactSite[],
  cap: number,
): FactsEnvelope {
  const freq = callSymbolFreq(raw);

  const sliced = sliceByFilter(
    q,
    of,
    raw,
  );

  if (q.format === "summary") return summaryEnvelope(of, sliced);

  const ranked = dropSignatureTypeSites(
    of,
    rankPage(
      q,
      of,
      sliced,
      freq,
    ),
  );

  const listed = cutSitesFile(q.sitesFile, ranked);
  const visible = excludeSites(q.exclude, listed);
  const start = pageStart(q.cursor);
  const page = visible.slice(start, start + cap);
  const truncated = start + page.length < visible.length;

  attachSnippetsIndex(
    src,
    page,
    q.include,
  );

  attachLib(src, page);
  const sites = q.countsOnly ? page : dropArgRefSites(page);

  const shaped =
    q.format === "compact"
      ? (toCompactSites(sites) as unknown as FactSite[])
      : sites;

  return {
    ...(of ? { of } : {}),
    count: sites.length,
    sites: q.countsOnly ? [] : shaped,
    ...fileListFields(sites, truncated),
    ...(truncated ? { cursor: start + page.length } : {}),
  };
}

export function emptyHits(
  reason: "no-issue" | "no-semantic" | "no-name",
): SearchEnvelope {
  return {
    hits: [],
    count: 0,
    why: { reason },
  };
}

export function finishSearchHits(
  src: QuerySource,
  q: { include?: string[]; limit?: number; cursor?: number },
  hits: SearchHit[],
  emptyWhy: "no-issue" | "no-name" = "no-issue",
): SearchEnvelope {
  const cap = q.limit ?? FACTS_CAP;
  const start = pageStart(q.cursor);
  const sliced = hits.slice(start, start + cap);
  const truncated = start + sliced.length < hits.length;

  attachSnippetsIndex(
    src,
    sliced,
    q.include,
  );

  attachLib(src, sliced);

  return {
    hits: sliced,
    count: sliced.length,
    ...(truncated ? { truncated: true, cursor: start + sliced.length } : {}),
    ...(sliced.length === 0 && start === 0
      ? { why: { reason: emptyWhy } }
      : {}),
  };
}

export function nameForChunk(graph: GraphData, chunk: Chunk): string {
  if (chunk.symbol) {
    const name = nameForSymbol(
      graph,
      chunk.file,
      chunk.symbol,
    );

    if (name) return name;
  }

  return chunk.file;
}

export function stampRepo<T>(obj: T, repo?: string): T {
  if (repo) (obj as T & { repo?: string }).repo = repo;

  return obj;
}
