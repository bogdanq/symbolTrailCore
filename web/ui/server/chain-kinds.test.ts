import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  openIndex,
  writeRepo,
  type RepoMaps,
} from "../../../src/sqlite/store.ts";
import { readChain, readDeclPage } from "./chain.ts";
import { parsePageQuery } from "./page.ts";

it("preserves generic parameter kinds in stored chain and declaration rows", () => {
  const root = mkdtempSync(path.join(tmpdir(), "chain-kinds-"));
  const db = openIndex(path.join(root, "index.sqlite"));

  try {
    const file = "entry.ts";

    const maps: RepoMaps = {
      fileMap: {
        [file]: {
          id: file,
          absPath: path.join(root, file),
          out: [],
          in: [],
          exports: {},
        },
      },
      factsMap: {
        [file]: {
          facts: [
            {
              role: "decl",
              name: "T",
              symbol: "entry.ts//identity/T/type-parameter",
              line: 1,
              declKind: "type-parameter",
            },
          ],
        },
      },
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    writeRepo(
      db,
      "app",
      maps,
      { root, at: "one" },
    );

    const chain = readChain(db, "app");

    const page = readDeclPage(
      db,
      parsePageQuery(new URLSearchParams({ pageSize: "100" })),
    );

    assert.equal(chain[0]?.declKind, "type-parameter");
    assert.equal(page.items[0]?.declKind, "type-parameter");
  }

  finally {
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});
