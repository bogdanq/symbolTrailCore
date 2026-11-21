import assert from "node:assert/strict";
import { it } from "node:test";
import type { ParsedFile } from "../code-index/run/parse/parse-pool.ts";
import { encodeParsedFile } from "./parse-codec.ts";
import { ParseCacheError } from "./parse-codec/error.ts";
import { openIndex, readParsedFiles, writeRepo } from "./store.ts";

const FILE = "entry.ts";

function readCorruptedMetadata(payload: Buffer, metadataOnly: boolean): void {
  const db = openIndex(":memory:");

  try {
    writeRepo(
      db,
      "app",
      {
        fileMap: {
          [FILE]: {
            id: FILE,
            absPath: `/app/${FILE}`,
            in: [],
            out: [],
            exports: {},
          },
        },
        factsMap: {},
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: { chunks: [] },
        encodedSyntax: { [FILE]: { payload, contentHash: "hash" } },
      },
      { root: "/app", at: "test" },
    );

    readParsedFiles(
      db,
      "app",
      { allowStale: true, metadataOnly },
    );
  }

  finally {
    db.close();
  }
}

function encoded(): Buffer {
  const parsed: ParsedFile = {
    id: FILE,
    facts: [],
    imports: [],
    draft: { local: {}, bindings: [], named: [], from: [] },
    contentHash: "hash",
  };

  return encodeParsedFile(parsed);
}

it("оборачивает повреждённый JSON метаданных с исходной причиной при обоих режимах чтения", () => {
  const payload = encoded();
  payload[9] = "!".charCodeAt(0);

  for (const metadataOnly of [false, true]) {
    assert.throws(
      () => readCorruptedMetadata(payload, metadataOnly),
      (error: unknown) =>
        error instanceof ParseCacheError &&
        error.message === "Некорректный JSON синтаксического кэша" &&
        error.cause instanceof SyntaxError,
    );
  }
});

it("отклоняет выход длины метаданных за границы payload", () => {
  const payload = encoded();
  payload.writeUInt32LE(payload.length, 5);

  for (const metadataOnly of [false, true]) {
    assert.throws(
      () => readCorruptedMetadata(payload, metadataOnly),
      ParseCacheError,
    );
  }
});
