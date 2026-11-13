/** Сборка RepoSnapshot из таблиц одного repo. */
import type { FactsMap } from "../../code-index/fact-graph";
import type { Chunk, ChunkMap } from "../../code-index/chunk";
import type { GitMap, IssueMap } from "../../code-index/git";
import type {
  EdgeKind,
  FileTag,
  InEdge,
  Node,
  OutEdge,
} from "../../code-index/file-graph";
import type { IndexDb } from "../open";
import type { RepoSnapshot } from "../types";
import { hasVectorSearch } from "../vec";
import { readFacts } from "./snapshot-facts";
import { attachExports } from "./exports";

/** Dim модели bge / chunk_vec float[768]. */
const EMBED_DIM = 768;

type RepoRow = {
  name: string;
  root: string;
  pkg: string | null;
  at: string;
  head_sha: string | null;
};

type EdgeJoin = {
  id: number;
  repo: string;
  from_file: string;
  to_file: string;
  kind: EdgeKind;
  line: number | null;
  to_repo: string | null;
  side_effect: 1 | null;
  import_range: string | null;
  spec_name: string | null;
  spec_line: number | null;
};

function pushAt<T>(groups: Record<string, T[]>, key: string, item: T): void {
  (groups[key] ??= []).push(item);
}

function readRepoRow(db: IndexDb, repoName: string): RepoRow | undefined {
  return db
    .prepare("SELECT name, root, pkg, at, head_sha FROM repo WHERE name = ?")
    .get(repoName) as RepoRow | undefined;
}

function readFileMap(db: IndexDb, repoName: string): Record<string, Node> {
  const rows = db
    .prepare("SELECT id, abs_path, tag FROM file WHERE repo = ? ORDER BY id")
    .all(repoName) as { id: string; abs_path: string; tag: FileTag | null }[];

  const fileMap: Record<string, Node> = {};

  for (const row of rows) {
    const node: Node = {
      id: row.id,
      absPath: row.abs_path,
      out: [],
      in: [],
      exports: {},
    };

    if (row.tag === "test") node.tag = "test";

    fileMap[row.id] = node;
  }

  return fileMap;
}

type SpecLine = { name: string; line: number | null };

function groupEdges(
  rows: EdgeJoin[],
): Map<number, { row: EdgeJoin; specs: SpecLine[] }> {
  const groups = new Map<number, { row: EdgeJoin; specs: SpecLine[] }>();

  for (const row of rows) {
    const group = groups.get(row.id) ?? { row, specs: [] };

    if (row.spec_name != null)
      group.specs.push({ name: row.spec_name, line: row.spec_line });

    groups.set(row.id, group);
  }

  return groups;
}

function nameLineOf(specs: SpecLine[]): Record<string, number> | undefined {
  const lines: Record<string, number> = {};

  for (const spec of specs) {
    if (spec.line != null) lines[spec.name] = spec.line;
  }

  return Object.keys(lines).length > 0 ? lines : undefined;
}

function attachEdges(
  db: IndexDb,
  repoName: string,
  fileMap: Record<string, Node>,
): void {
  const rows = db
    .prepare(
      `SELECT e.id, e.repo, e.from_file, e.to_file, e.kind, e.line, e.to_repo, e.side_effect, e.import_range,
              s.name AS spec_name, s.line AS spec_line
       FROM file_edge e
       LEFT JOIN edge_specifier s ON s.edge_id = e.id
       WHERE e.repo = ? OR e.to_repo = ?
       ORDER BY e.id, s.ord`,
    )
    .all(repoName, repoName) as EdgeJoin[];

  for (const { row, specs } of groupEdges(rows).values()) {
    attachOutEdge(
      fileMap,
      repoName,
      row,
      specs,
    );

    attachInEdge(
      fileMap,
      repoName,
      row,
      specs,
    );
  }
}

function stampSpecifierLines(
  edge: { line?: number; nameLine?: Record<string, number> },
  statementLine: number | null,
  specs: SpecLine[],
): void {
  if (statementLine != null) edge.line = statementLine;

  const nameLine = nameLineOf(specs);

  if (nameLine) edge.nameLine = nameLine;
}

function attachOutEdge(
  fileMap: Record<string, Node>,
  repoName: string,
  row: EdgeJoin,
  specs: SpecLine[],
): void {
  if (row.repo !== repoName) return;

  const from = fileMap[row.from_file];

  if (!from) return;

  const edge: OutEdge = {
    to: row.to_file,
    kind: row.kind,
    specifiers: specs.map((s) => s.name),
  };

  stampSpecifierLines(
    edge,
    row.line,
    specs,
  );

  if (row.to_repo != null) edge.repo = row.to_repo;

  if (row.side_effect === 1) edge.sideEffect = true;

  if (row.import_range != null)
    edge.importRange = JSON.parse(row.import_range) as NonNullable<
      OutEdge["importRange"]
    >;

  from.out.push(edge);
}

function attachInEdge(
  fileMap: Record<string, Node>,
  repoName: string,
  row: EdgeJoin,
  specs: SpecLine[],
): void {
  const sameRepo = row.to_repo == null && row.repo === repoName;
  const crossRepo = row.to_repo === repoName;

  if (!sameRepo && !crossRepo) return;

  const target = fileMap[row.to_file];

  if (!target) return;

  const incoming: InEdge = {
    from: row.from_file,
    kind: row.kind,
    specifiers: specs.map((s) => s.name),
  };

  stampSpecifierLines(
    incoming,
    row.line,
    specs,
  );

  if (crossRepo) incoming.repo = row.repo;

  if (row.side_effect === 1) incoming.sideEffect = true;

  if (row.import_range != null)
    incoming.importRange = JSON.parse(row.import_range) as NonNullable<
      InEdge["importRange"]
    >;

  target.in.push(incoming);
}

function readGit(db: IndexDb, repoName: string): GitMap {
  const gitMap: GitMap = {
    commits: {},
    blame: {},
    decl_lines: {},
    sha_points: {},
  };

  const commits = db
    .prepare(
      `SELECT sha, author, at, message FROM "commit" WHERE repo = ? ORDER BY sha`,
    )
    .all(repoName) as {
    sha: string;
    author: string;
    at: string;
    message: string;
  }[];

  for (const row of commits) {
    gitMap.commits[row.sha] = {
      author: row.author,
      at: row.at,
      message: row.message,
    };
  }

  const blame = db
    .prepare(
      "SELECT file, start, end, sha FROM blame WHERE repo = ? ORDER BY file, start",
    )
    .all(repoName) as {
    file: string;
    start: number;
    end: number;
    sha: string;
  }[];

  for (const row of blame) {
    pushAt(
      gitMap.blame,
      row.file,
      { start: row.start, end: row.end, sha: row.sha },
    );
  }

  const declLines = db
    .prepare(
      "SELECT symbol, file, line_start, line_end FROM decl_line WHERE repo = ? ORDER BY symbol",
    )
    .all(repoName) as {
    symbol: string;
    file: string;
    line_start: number;
    line_end: number;
  }[];

  for (const row of declLines) {
    gitMap.decl_lines[row.symbol] = {
      file: row.file,
      symbol: row.symbol,
      line_start: row.line_start,
      line_end: row.line_end,
    };
  }

  const points = db
    .prepare(
      "SELECT sha, file, symbol FROM sha_point WHERE repo = ? ORDER BY rowid",
    )
    .all(repoName) as { sha: string; file: string; symbol: string }[];

  for (const row of points) {
    pushAt(
      gitMap.sha_points,
      row.sha,
      { file: row.file, symbol: row.symbol },
    );
  }

  return gitMap;
}

function readIssues(db: IndexDb, repoName: string): IssueMap {
  const issueMap: IssueMap = { issues: {}, commit_issue: {} };

  const issues = db
    .prepare(
      "SELECT id, title, status, url FROM issue WHERE repo = ? ORDER BY id",
    )
    .all(repoName) as {
    id: string;
    title: string;
    status: string;
    url: string;
  }[];

  for (const row of issues) {
    issueMap.issues[row.id] = {
      id: row.id,
      title: row.title,
      status: row.status,
      url: row.url,
    };
  }

  const links = db
    .prepare(
      "SELECT sha, issue_id FROM commit_issue WHERE repo = ? ORDER BY rowid",
    )
    .all(repoName) as { sha: string; issue_id: string }[];

  for (const row of links)
    pushAt(
      issueMap.commit_issue,
      row.sha,
      row.issue_id,
    );

  return issueMap;
}

function embeddingFromBlob(raw: unknown): number[] | undefined {
  if (raw == null) return undefined;

  if (!Buffer.isBuffer(raw)) return undefined;

  if (raw.byteLength !== EMBED_DIM * 4) return undefined;

  const f32 = new Float32Array(
    raw.buffer,
    raw.byteOffset,
    EMBED_DIM,
  );

  return Array.from(f32);
}

function readChunks(db: IndexDb, repoName: string): ChunkMap {
  const vectors = hasVectorSearch(db);
  const embedding = vectors ? "v.embedding" : "NULL AS embedding";
  const join = vectors ? "LEFT JOIN chunk_vec v ON v.chunk_id = c.id" : "";

  const rows = db
    .prepare(
      `SELECT c.file, c.symbol, c.line, c.span_start, c.span_end, c.text, ${embedding}
       FROM chunk c
       ${join}
       WHERE c.repo = ?
       ORDER BY c.id`,
    )
    .all(repoName) as {
    file: string;
    symbol: string | null;
    line: number;
    span_start: number;
    span_end: number;
    text: string;
    embedding: Buffer | null;
  }[];

  const chunks: Chunk[] = rows.map((row) => {
    const chunk: Chunk = {
      file: row.file,
      line: row.line,
      span_start: row.span_start,
      span_end: row.span_end,
      text: row.text,
    };

    if (row.symbol != null) chunk.symbol = row.symbol;

    const embedding = embeddingFromBlob(row.embedding);

    if (embedding) chunk.embedding = embedding;

    return chunk;
  });

  return { chunks };
}

export function readFactsMap(
  db: IndexDb,
  repoName: string,
  options?: {
    skipFiles?: readonly string[];
    declarationsOnly?: boolean;
    files?: readonly string[];
  },
): FactsMap {
  return readFacts(
    db,
    repoName,
    options?.skipFiles,
    options?.declarationsOnly,
    options?.files,
  ).factsMap;
}

export function readSnapshot(
  db: IndexDb,
  repoName: string,
): RepoSnapshot | undefined {
  const repo = readRepoRow(db, repoName);

  if (!repo) return undefined;

  const fileMap = readFileMap(db, repoName);

  attachEdges(
    db,
    repoName,
    fileMap,
  );

  attachExports(
    db,
    repoName,
    fileMap,
  );

  const { factsMap, libs } = readFacts(db, repoName);

  const snap: RepoSnapshot = {
    fileMap,
    factsMap,
    gitMap: readGit(db, repoName),
    issueMap: readIssues(db, repoName),
    chunkMap: readChunks(db, repoName),
    meta: { root: repo.root, at: repo.at, headSha: repo.head_sha },
  };

  if (repo.pkg != null) snap.pkg = repo.pkg;

  if (libs.length > 0) snap.libs = libs;

  return snap;
}
