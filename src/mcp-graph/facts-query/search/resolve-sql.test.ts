/** SQL KNN: writeRepo → resolve({ q }) / similar без полного скана chunk-map. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { embed, EMBED_DIM } from "../../../code-index/chunk";
import type { Node } from "../../../code-index/file-graph/types";
import { openIndex, writeRepo, type RepoMaps } from "../../../sqlite/store.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import { graphQuery } from "../graph/index.ts";
import { resolvePointsQuery } from "./resolve.ts";

function node(id: string, absPath: string, extra: Partial<Node> = {}): Node {
  return {
    id,
    absPath,
    out: extra.out ?? [],
    in: [],
    exports: extra.exports ?? {},
    ...(extra.tag ? { tag: extra.tag } : {}),
  };
}

async function withSqlIndex(
  run: (
    index: ReturnType<typeof indexFromMaps>,
    dbPath: string,
  ) => void | Promise<void>,
  vectorFor: (text: string) => Promise<number[]> = embed,
): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chunk-sql-"));
  const dbPath = path.join(dir, "index.sqlite");
  const db = openIndex(dbPath);

  try {
    const fooText = "foo rejects empty";
    const sideText = "side effect module";

    const maps: RepoMaps = {
      fileMap: {
        "a.js": node(
          "a.js",
          "/app/a.js",
          {
            exports: { foo: { file: "a.js", line: 1 } },
          },
        ),
        "b.js": node("b.js", "/app/b.js"),
      },
      factsMap: {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "b.js///foo/call",
              line: 2,
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
          ],
        },
      },
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: {
        chunks: [
          {
            file: "a.js",
            symbol: "a.js///foo/function",
            line: 1,
            span_start: 0,
            span_end: fooText.length,
            text: fooText,
            embedding: await vectorFor(fooText),
          },
          {
            file: "b.js",
            line: 1,
            span_start: 0,
            span_end: sideText.length,
            text: sideText,
            embedding: await vectorFor(sideText),
          },
        ],
      },
    };

    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "t" },
    );

    const snap = {
      fileMap: maps.fileMap,
      factsMap: maps.factsMap,
      meta: { root: "/app", at: "t" },
      chunkMap: maps.chunkMap,
    };

    // read back would also work; maps already have embeddings
    const graph = graphFromMaps(
      snap.fileMap,
      snap.factsMap,
      snap.meta,
      {
        chunkMap: snap.chunkMap,
      },
    );

    const index = indexFromMaps([graph], {
      root: dir,
      roots: [{ name: "app", path: "/app" }],
    });

    index.dbPath = dbPath;
    await run(index, dbPath);
  }

  finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("resolve/similar SQL KNN", () => {
  it("resolve q reject empty hits foo via chunk_vec", async () => {
    await withSqlIndex(async (index) => {
      const env = await resolvePointsQuery(index, { q: "reject empty" });
      assert.equal(env.why, undefined);

      const hit = env.hits.find((h) => h.file === "a.js" && h.name === "foo");

      assert.equal(hit?.role, "decl");
      assert.equal(hit?.symbol, "a.js///foo/function");
      assert.equal(hit?.line, 1);
    });
  });

  it("resolve q refuse blank value hits foo via chunk_vec without shared tokens", async () => {
    await withSqlIndex(async (index) => {
      const env = await resolvePointsQuery(index, { q: "refuse blank value" });
      assert.equal(env.why, undefined);
      const top = env.hits[0];
      assert.equal(top?.file, "a.js");
      assert.equal(top?.name, "foo");
      assert.equal(top?.role, "decl");
      assert.equal(top?.symbol, "a.js///foo/function");
    });
  });

  it("resolve q ranks stored vectors without boosting matching declaration names", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chunk-sql-name-"));
    const dbPath = path.join(dir, "index.sqlite");
    const db = openIndex(dbPath);

    try {
      const targetText = "walk files already listed";
      const neighborText = "collects diffPath before write and checks sha";
      const phrase = "collects diffPath before write";
      const embedding = await embed(phrase, { query: true });

      const maps: RepoMaps = {
        fileMap: {
          "a.js": node("a.js", "/app/a.js"),
        },
        factsMap: {
          "a.js": {
            facts: [
              {
                role: "decl",
                name: "collectDiffPaths",
                symbol: "a.js///collectDiffPaths/function",
                line: 23,
                declKind: "function",
              },
              {
                role: "decl",
                name: "isZeroSha",
                symbol: "a.js///isZeroSha/function",
                line: 40,
                declKind: "function",
              },
            ],
          },
        },
        gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
        issueMap: { issues: {}, commit_issue: {} },
        chunkMap: {
          chunks: [
            {
              file: "a.js",
              symbol: "a.js///collectDiffPaths/function",
              line: 23,
              span_start: 0,
              span_end: targetText.length,
              text: targetText,
              embedding: embedding.map((value) => -value),
            },
            {
              file: "a.js",
              symbol: "a.js///isZeroSha/function",
              line: 40,
              span_start: 0,
              span_end: neighborText.length,
              text: neighborText,
              embedding,
            },
          ],
        },
      };

      writeRepo(
        db,
        "app",
        maps,
        { root: "/app", at: "t" },
      );

      const graph = graphFromMaps(
        maps.fileMap,
        maps.factsMap,
        { root: "/app", at: "t" },
        {
          chunkMap: maps.chunkMap,
        },
      );

      const index = indexFromMaps([graph], {
        root: dir,
        roots: [{ name: "app", path: "/app" }],
      });

      index.dbPath = dbPath;

      const env = await resolvePointsQuery(index, {
        q: phrase,
      });

      const names = env.hits.map((h) => h.name);

      const target = names.indexOf("collectDiffPaths");
      const neighbor = names.indexOf("isZeroSha");
      assert.ok(target >= 0, names.join(","));
      assert.ok(neighbor >= 0, names.join(","));
      assert.ok(neighbor < target, names.join(","));
    }

    finally {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("graph include similar ranks by stored vectors in SQL", async () => {
    await withSqlIndex(async (index) => {
      const env = graphQuery(index, {
        file: "a.js",
        symbol: "foo",
        include: ["similar"],
      });

      assert.ok(env.similar && env.similar.length > 0);

      assert.ok(
        env.similar.every(
          (s) => !(s.file === "a.js" && s.symbol === "a.js///foo/function"),
        ),
      );

      assert.ok(
        env.similar.some((s) => s.file === "b.js" && s.symbol === undefined),
      );
    });
  });

  it("compact keeps similar hints from stored SQL vectors", async () => {
    await withSqlIndex(
      (index) => {
        const query = { file: "a.js", symbol: "foo", include: ["similar"] };
        const full = graphQuery(index, query);
        const compact = graphQuery(index, { ...query, format: "compact" });

        assert.ok(compact.sites.length > 0);
        assert.ok(compact.similar?.some((hit) => hit.file === "b.js"));
        assert.deepEqual(compact.similar, full.similar);
      },
      async () => Array.from({ length: EMBED_DIM }, (_, i) => Number(i === 0)),
    );
  });
});
