/** Лёгкий file-map из SQL: file + edges + exports. Без fact/git/chunk. */
import type { IndexDb } from "../open";
import { libraryCardFromRow, type LibraryCardSqlRow } from "../library-card";
import type { LibCard } from "../../code-index/fact-graph";
import type {
  EdgeKind,
  FileTag,
  InEdge,
  Node,
  OutEdge,
} from "../../code-index/file-graph/types";
import type { RepoMaps } from "../types";
import { attachExports } from "./exports";

export { sqlEdgesBySpecifierName, type SpecifierEdge } from "./specifier-edges";

type FileMap = RepoMaps["fileMap"];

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
  fileMap: FileMap,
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
  fileMap: FileMap,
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

/** file + file_edge + export одного repo. */
export function readFileSkeleton(db: IndexDb, repoName: string): FileMap {
  const rows = db
    .prepare("SELECT id, abs_path, tag FROM file WHERE repo = ? ORDER BY id")
    .all(repoName) as { id: string; abs_path: string; tag: FileTag | null }[];

  const fileMap: FileMap = {};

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

  const edgeRows = db
    .prepare(
      `SELECT e.id, e.repo, e.from_file, e.to_file, e.kind, e.line, e.to_repo, e.side_effect, e.import_range,
              s.name AS spec_name, s.line AS spec_line
       FROM file_edge e
       LEFT JOIN edge_specifier s ON s.edge_id = e.id
       WHERE e.repo = ? OR e.to_repo = ?
       ORDER BY e.id, s.ord`,
    )
    .all(repoName, repoName) as EdgeJoin[];

  for (const { row, specs } of groupEdges(edgeRows).values()) {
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

  attachExports(
    db,
    repoName,
    fileMap,
  );

  return fileMap;
}

export function readLibs(db: IndexDb, repoName: string): LibCard[] {
  return (
    db
      .prepare(
        "SELECT pkg, name, signature, version, symbol FROM lib WHERE repo = ? ORDER BY id",
      )
      .all(repoName) as LibraryCardSqlRow[]
  ).map(libraryCardFromRow);
}

export function readRepoMeta(
  db: IndexDb,
  repoName: string,
): { root: string; at: string } | undefined {
  const row = db
    .prepare("SELECT root, at FROM repo WHERE name = ?")
    .get(repoName) as { root: string; at: string } | undefined;

  return row;
}

/** Stored fingerprint of a file; absent row and NULL remain distinct. */
export function readFileContentHash(
  db: IndexDb,
  repo: string,
  file: string,
): string | null | undefined {
  const row = db
    .prepare("SELECT content_hash FROM file WHERE repo = ? AND id = ?")
    .get(repo, file) as { content_hash: string | null } | undefined;

  return row?.content_hash;
}
