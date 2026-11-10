/** Удаление прежнего FTS не меняет публикацию, чанки и векторный индекс. */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import {
  SCHEMA_VERSION,
  countVectorChunksInRepos,
  openIndex,
  openIndexRead,
  readPublication,
  readRepo,
  readSchemaVersion,
  writeRepo,
  type IndexDb,
  type RepoMaps,
} from "./store.ts";

const LEGACY_SEARCH_SQL = `
  CREATE VIRTUAL TABLE chunk_fts USING fts5(
    text, repo UNINDEXED, content='chunk', content_rowid='id'
  );
  CREATE TRIGGER chunk_ai AFTER INSERT ON chunk BEGIN
    INSERT INTO chunk_fts(rowid, text, repo) VALUES (new.id, new.text, new.repo);
  END;
  CREATE TRIGGER chunk_ad AFTER DELETE ON chunk BEGIN
    INSERT INTO chunk_fts(chunk_fts, rowid, text, repo)
    VALUES ('delete', old.id, old.text, old.repo);
  END;
  CREATE TRIGGER chunk_au AFTER UPDATE ON chunk BEGIN
    INSERT INTO chunk_fts(chunk_fts, rowid, text, repo)
    VALUES ('delete', old.id, old.text, old.repo);
    INSERT INTO chunk_fts(rowid, text, repo) VALUES (new.id, new.text, new.repo);
  END;
  INSERT INTO chunk_fts(chunk_fts) VALUES ('rebuild');
`;

function legacySearchObjects(db: IndexDb): { name: string }[] {
  return db
    .prepare(
      `
    SELECT name FROM sqlite_schema
    WHERE name LIKE 'chunk_fts%'
       OR name IN ('chunk_ai', 'chunk_ad', 'chunk_au')
    ORDER BY name
  `,
    )
    .all() as { name: string }[];
}

function maps(text: string): RepoMaps {
  return {
    fileMap: {
      "a.js": {
        id: "a.js",
        absPath: "/app/a.js",
        out: [],
        in: [],
        exports: {},
      },
    },
    factsMap: {},
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: {
      chunks: [
        {
          file: "a.js",
          line: 1,
          span_start: 0,
          span_end: text.length,
          text,
          embedding: Array.from({ length: 768 }, (_, index) =>
            index === 0 ? 1 : 0,
          ),
        },
      ],
    },
  };
}

it("creates a vector index without FTS tables or triggers", () => {
  const db = openIndex(":memory:");

  try {
    assert.deepEqual(legacySearchObjects(db), []);
    assert.equal(readSchemaVersion(db), SCHEMA_VERSION);

    assert.ok(
      db
        .prepare("SELECT 1 FROM sqlite_schema WHERE name = 'chunk_ad_vec'")
        .get(),
    );
  }

  finally {
    db.close();
  }
});

it("keeps legacy readers compatible and removes FTS only on writable reopen without republishing", () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "chunk-search-schema-"),
  );

  const file = path.join(directory, "index.sqlite");
  const initial = openIndex(file);
  const expected = maps("legacy searchable content");

  try {
    writeRepo(
      initial,
      "app",
      expected,
      { root: "/app", at: "before" },
    );

    initial.exec(LEGACY_SEARCH_SQL);
    const publication = readPublication(initial);
    const legacyObjects = legacySearchObjects(initial);
    initial.close();
    const reader = openIndexRead(file);

    try {
      assert.ok(legacyObjects.length > 3);
      assert.deepEqual(legacySearchObjects(reader), legacyObjects);
      assert.equal(readPublication(reader), publication);
      assert.equal(readSchemaVersion(reader), SCHEMA_VERSION);
      assert.deepEqual(readRepo(reader, "app")?.chunkMap, expected.chunkMap);
    }

    finally {
      reader.close();
    }

    for (let reopen = 0; reopen < 2; reopen += 1) {
      const writer = openIndex(file);

      try {
        assert.deepEqual(legacySearchObjects(writer), []);
        assert.equal(readPublication(writer), publication);
        assert.equal(readSchemaVersion(writer), SCHEMA_VERSION);
        assert.equal(countVectorChunksInRepos(writer, ["app"]), 1);
        assert.deepEqual(readRepo(writer, "app")?.chunkMap, expected.chunkMap);
      }

      finally {
        writer.close();
      }
    }

    const writer = openIndex(file);

    try {
      const replacement = maps("replacement content");

      writeRepo(
        writer,
        "app",
        replacement,
        { root: "/app", at: "after" },
      );

      assert.deepEqual(readRepo(writer, "app")?.chunkMap, replacement.chunkMap);
      assert.equal(countVectorChunksInRepos(writer, ["app"]), 1);
      assert.deepEqual(legacySearchObjects(writer), []);
    }

    finally {
      writer.close();
    }
  }

  finally {
    if (initial.open) initial.close();

    fs.rmSync(directory, { recursive: true, force: true });
  }
});
