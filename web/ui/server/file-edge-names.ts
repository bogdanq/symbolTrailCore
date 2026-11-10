import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { CursorPage } from "../src/api/common/types.ts";
import type { FileEdgeName } from "../src/api/files/types.ts";
import { parsePageQuery } from "./page.ts";
import { SliceNotFound } from "./sql-util.ts";

export class EdgeNamesRequestError extends Error {
  constructor() {
    super("неверный курсор или id связи");
  }
}

export function edgeNamesCursor(
  world: string,
  edgeId: number,
  after: number,
): string {
  return Buffer.from(JSON.stringify({ world, edgeId, after })).toString(
    "base64url",
  );
}

function afterOf(raw: string | null, world: string, edgeId: number): number {
  if (raw === null) return -1;

  if (
    !/^[A-Za-z0-9_-]+$/.test(raw) ||
    Buffer.from(raw, "base64url").toString("base64url") !== raw
  ) {
    throw new EdgeNamesRequestError();
  }

  let value: unknown;

  try {
    value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  }

  catch {
    throw new EdgeNamesRequestError();
  }

  if (
    typeof value !== "object" ||
    value === null ||
    !("world" in value) ||
    value.world !== world ||
    !("edgeId" in value) ||
    value.edgeId !== edgeId ||
    !("after" in value) ||
    typeof value.after !== "number" ||
    !Number.isSafeInteger(value.after) ||
    value.after < 0
  ) {
    throw new EdgeNamesRequestError();
  }

  return value.after;
}

type NameRow = {
  ord: number;
  name: string;
  line: number | null;
  decl_file: string | null;
  decl_line: number | null;
};

export function readFileEdgeNames(
  db: IndexDb,
  world: string,
  params: URLSearchParams,
): CursorPage<FileEdgeName> {
  const rawId = params.get("edgeId") ?? "";
  const edgeId = Number(rawId);

  if (!/^[1-9]\d*$/.test(rawId) || !Number.isSafeInteger(edgeId)) {
    throw new EdgeNamesRequestError();
  }

  const after = afterOf(
    params.get("cursor"),
    world,
    edgeId,
  );

  const { pageSize } = parsePageQuery(params);

  const edge = db
    .prepare<[number], { id: number }>("SELECT id FROM file_edge WHERE id = ?")
    .get(edgeId);

  if (!edge) throw new SliceNotFound();

  const rows = db
    .prepare<[number, number, number], NameRow>(
      `
    SELECT s.ord, s.name, s.line, x.decl_file, x.line AS decl_line
    FROM edge_specifier s
    JOIN file_edge e ON e.id = s.edge_id
    LEFT JOIN export x ON x.repo = COALESCE(e.to_repo, e.repo)
      AND x.file = e.to_file AND x.name = s.name
    WHERE s.edge_id = ? AND s.ord > ?
    ORDER BY s.ord LIMIT ?
  `,
    )
    .all(
      edgeId,
      after,
      pageSize + 1,
    );

  const hasMore = rows.length > pageSize;

  if (hasMore) rows.pop();

  const items = rows.map((row) => ({
    ord: row.ord,
    name: row.name,
    line: row.line,
    declaration:
      row.decl_file !== null && row.decl_line !== null
        ? { file: row.decl_file, line: row.decl_line }
        : null,
  }));

  const last = items[items.length - 1];

  return {
    items,
    nextCursor:
      hasMore && last
        ? edgeNamesCursor(
            world,
            edgeId,
            last.ord,
          )
        : null,
  };
}
