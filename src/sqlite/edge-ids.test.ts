import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  readFileSkeleton,
  readOutgoingEdges,
  readRepo,
  writeRepo,
  type RepoMaps,
} from "./store.ts";

function mapsOf(file: string): RepoMaps {
  return {
    fileMap: {
      [file]: {
        id: file,
        absPath: `/app/${file}`,
        out: [{ to: "target.ts", kind: "import", specifiers: ["target"] }],
        in: [],
        exports: {},
      },
    },
    factsMap: {},
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

it("сохраняет specifiers при ID ребра выше Number.MAX_SAFE_INTEGER", (test) => {
  const db = openIndex(":memory:");
  test.after(() => db.close());

  writeRepo(
    db,
    "seed",
    mapsOf("seed.ts"),
    { root: "/seed", at: "test" },
  );

  const boundary = BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1);
  db.exec("DELETE FROM edge_specifier");
  db.prepare("UPDATE file_edge SET id = ?").run(boundary);

  writeRepo(
    db,
    "app",
    mapsOf("entry.ts"),
    { root: "/app", at: "test" },
  );

  const row = db
    .prepare(
      `
    SELECT e.id, s.edge_id, s.name
    FROM file_edge e JOIN edge_specifier s ON s.edge_id = e.id
    WHERE e.repo = 'app'
  `,
    )
    .safeIntegers(true)
    .get();

  assert.deepEqual(row, {
    id: boundary + BigInt(1),
    edge_id: boundary + BigInt(1),
    name: "target",
  });
});

it("читает соседние ID рёбер выше Number.MAX_SAFE_INTEGER раздельно", (test) => {
  const db = openIndex(":memory:");
  test.after(() => db.close());

  writeRepo(
    db,
    "app",
    mapsOf("entry.ts"),
    { root: "/app", at: "test" },
  );

  db.exec("DELETE FROM file_edge");
  const boundary = BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1);

  const insert = db.prepare(
    "INSERT INTO file_edge(id, repo, from_file, to_file, kind) VALUES (?, 'app', 'entry.ts', ?, 'import')",
  );

  for (const [offset, target] of ["first.ts", "second.ts"].entries()) {
    const id = boundary + BigInt(offset);
    insert.run(id, target);

    db.prepare(
      "INSERT INTO edge_specifier(edge_id, ord, name) VALUES (?, 0, ?)",
    ).run(id, target);
  }

  const expected = ["first.ts", "second.ts"].map((to) => ({
    to,
    kind: "import",
    specifiers: [to],
  }));

  assert.deepEqual(readOutgoingEdges(db, "app")["entry.ts"], expected);
  assert.deepEqual(readFileSkeleton(db, "app")["entry.ts"]?.out, expected);
  assert.deepEqual(readRepo(db, "app")?.fileMap["entry.ts"]?.out, expected);
});
