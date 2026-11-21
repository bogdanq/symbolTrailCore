import assert from "node:assert/strict";
import { buildFactsMap } from "../src/code-index/fact-graph";
import { buildFileGraph } from "../src/code-index/file-graph";
import { createJavascriptPack } from "../src/code-index/lang";
import { buildSnapshotWork } from "../src/code-index/run/snapshot";
import { persistRoot } from "../src/code-index/run/pipeline";
import {
  openIndex,
  openIndexRead,
  readRepo,
  type RepoSnapshot,
} from "../src/sqlite/store.ts";

export type IndexFixture = { root: string; database: string };

export async function publish(input: IndexFixture) {
  const started = performance.now();

  const work = await buildSnapshotWork({
    name: "app",
    path: input.root,
    dbPath: input.database,
  });

  const db = openIndex(input.database);

  try {
    await persistRoot(
      db,
      "app",
      input.root,
      work.fileMap,
      null,
      { path: input.root },
      undefined,
      work.factsMap,
      {
        plan: work.plan ?? undefined,
        quiet: work.quiet,
        git: work.git,
        syntax: work.syntax,
        configuration: work.configuration,
      },
    );
  }

  finally {
    db.close();
  }

  return { work, elapsedMs: performance.now() - started };
}

function stored(input: IndexFixture): RepoSnapshot {
  const db = openIndexRead(input.database);

  try {
    const snapshot = readRepo(db, "app");
    assert.ok(snapshot);

    return snapshot;
  }

  finally {
    db.close();
  }
}

export function assertCleanEquivalent(input: IndexFixture): RepoSnapshot {
  const snapshot = stored(input);

  const { fileMap } = buildFileGraph(
    input.root,
    createJavascriptPack(input.root),
  );

  assert.deepEqual(snapshot.factsMap, buildFactsMap(fileMap));

  return snapshot;
}

export function invalidateSyntaxCache(
  input: IndexFixture,
  file?: string,
): void {
  const db = openIndex(input.database);

  try {
    if (file == null) {
      db.prepare("UPDATE file_parse SET version = version - 1").run();
    }

    else {
      db.prepare(
        "UPDATE file_parse SET version = version - 1 WHERE repo = ? AND file = ?",
      ).run("app", file);
    }
  }

  finally {
    db.close();
  }
}
