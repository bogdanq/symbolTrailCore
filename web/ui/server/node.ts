import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { ChainRow } from "../src/api/chain/types.ts";
import type { NodeDetail } from "../src/api/graph/types.ts";
import { canvasGraph } from "../src/pages/repo/utils/repo-view.ts";
import {
  testCallCount,
  callerFileCount,
} from "../src/pages/symbol/utils/view.ts";
import {
  prodCallMissing,
  symbolFanIn,
  symbolFanOut,
} from "../src/shared/utils/metrics.ts";
import { nodeId } from "../src/shared/utils/node-id.ts";
import { readChain, readDeclHead } from "./chain.ts";
import { readFiles, readFileRow } from "./files.ts";
import { readHeat } from "./heat.ts";

const EMPTY_NODE: Readonly<NodeDetail> = {
  file: null,
  decl: null,
  directory: null,
  heat: null,
  fanIn: 0,
  fanOut: 0,
  testCalls: 0,
  callers: 0,
  dead: false,
};

export class NodeRequestError extends Error {}

export function readNodeAt(
  db: IndexDb,
  repo: string,
  file: string,
  line: number,
): NodeDetail {
  if (repo === "" || file === "" || !Number.isSafeInteger(line) || line < 1) {
    throw new NodeRequestError(
      "нужны репозиторий, файл и положительная строка",
    );
  }

  readFileRow(
    db,
    repo,
    file,
  );

  const owner = db
    .prepare<{ repo: string; file: string; line: number }, { symbol: string }>(
      `
    SELECT f.symbol FROM fact f
    LEFT JOIN decl_line d ON d.repo = f.repo AND d.symbol = f.symbol
    WHERE f.repo = :repo AND f.file = :file AND f.role = 'decl'
      AND f.decl_kind IS NOT 'parameter'
      AND (f.line = :line OR :line BETWEEN d.line_start AND d.line_end)
    ORDER BY COALESCE(d.line_end - d.line_start, 0),
      f.line DESC, f.symbol, f.id
    LIMIT 1
  `,
    )
    .get({ repo, file, line });

  return owner
    ? readSymbolNode(
        db,
        repo,
        file,
        owner.symbol,
      )
    : { ...EMPTY_NODE };
}

export function readNode(
  db: IndexDb,
  repo: string,
  id: string,
  prefix = "",
): NodeDetail {
  const result = { ...EMPTY_NODE };

  if (id.startsWith("dir/")) {
    const graph = canvasGraph(
      "map",
      repo,
      prefix,
      readFiles(db, true),
      readChain(db, repo),
      false,
    );

    return {
      ...result,
      directory: graph.directories?.get(nodeId(repo, id)) ?? {
        repo,
        path: id.slice(4),
      },
    };
  }

  const file = db
    .prepare<[string, string], { id: string }>(
      "SELECT id FROM file WHERE repo = ? AND id = ?",
    )
    .get(repo, id);

  if (file) {
    const incoming = db
      .prepare<[string, string], { n: number }>(
        `
      SELECT COUNT(*) AS n FROM fact
      WHERE repo = ? AND origin_file = ? AND role = 'call'
        AND file <> origin_file AND origin_symbol IS NOT NULL AND origin_symbol <> ''
    `,
      )
      .get(repo, id);

    return {
      ...result,
      file: readFileRow(
        db,
        repo,
        id,
      ),
      fanIn: incoming?.n ?? 0,
      heat:
        readHeat(
          db,
          repo,
          id,
        )[0] ?? null,
    };
  }

  const declFile = id.startsWith("door/")
    ? db
        .prepare<
          { repo: string; id: string },
          { file: string; symbol: string }
        >(
          `
      SELECT f.file, f.symbol FROM export x JOIN fact f
        ON f.repo = x.repo AND f.file = x.decl_file AND f.role = 'decl'
        AND (f.line = x.line OR f.name = x.name)
      WHERE x.repo = :repo AND 'door/' || x.decl_file || '/' || x.name = :id
      ORDER BY CASE WHEN f.decl_kind = 'parameter' THEN 1 ELSE 0 END,
        CASE WHEN f.line = x.line AND f.name = x.name THEN 0
          WHEN f.line = x.line THEN 1 ELSE 2 END,
        f.line, f.symbol, x.file, f.id LIMIT 1
    `,
        )
        .get({ repo, id })
    : db
        .prepare<[string, string], { file: string; symbol: string }>(
          `
      SELECT file, symbol FROM fact WHERE repo = ? AND symbol = ? AND role = 'decl'
      ORDER BY file, line, id LIMIT 1
    `,
        )
        .get(repo, id);

  if (!declFile) return result;

  return readSymbolNode(
    db,
    repo,
    declFile.file,
    declFile.symbol,
  );
}

function readSymbolNode(
  db: IndexDb,
  repo: string,
  file: string,
  symbol: string,
): NodeDetail {
  const rows = readNodeRows(
    db,
    repo,
    symbol,
  );

  const tests = new Set(
    db
      .prepare<[string], { id: string }>(
        "SELECT id FROM file WHERE repo = ? AND tag = 'test'",
      )
      .all(repo)
      .map((row) => row.id),
  );

  return {
    ...EMPTY_NODE,
    decl: readDeclHead(
      db,
      repo,
      file,
      symbol,
    ),
    fanIn: symbolFanIn(rows, symbol),
    fanOut: symbolFanOut(rows, symbol),
    testCalls: testCallCount(
      rows,
      symbol,
      tests,
    ),
    callers: callerFileCount(rows, symbol),
    dead: prodCallMissing(
      rows,
      symbol,
      tests,
    ),
  };
}

function readNodeRows(db: IndexDb, repo: string, symbol: string): ChainRow[] {
  return db
    .prepare<{ repo: string; symbol: string }, ChainRow>(
      `
    WITH selected AS MATERIALIZED (
      SELECT c.id FROM fact_string s CROSS JOIN fact_data c
      WHERE s.value = :symbol AND c.origin_symbol_id = s.id
        AND c.repo = :repo AND c.role = 'call'
      UNION
      SELECT f.id FROM fact_string s CROSS JOIN fact_data d
      CROSS JOIN fact_data f
      WHERE s.value = :symbol AND d.symbol_id = s.id
        AND d.repo = :repo AND d.role = 'decl'
        AND f.repo = d.repo AND f.file_id = d.file_id
        AND f.role IN ('decl', 'call')
    )
    SELECT f.repo, f.file, f.line, f.role, f.name, f.symbol,
      f.origin_file AS originFile, f.origin_symbol AS originSymbol,
      f.origin_repo AS originRepo,
      dl.line_start AS lineStart, dl.line_end AS lineEnd
    FROM selected choice CROSS JOIN fact f
    LEFT JOIN decl_line dl ON dl.repo = f.repo AND dl.symbol = f.symbol
    WHERE f.id = choice.id
    ORDER BY f.file, f.line, f.id
  `,
    )
    .all({ repo, symbol });
}
