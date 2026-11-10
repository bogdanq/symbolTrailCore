import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { embed } from "../../../code-index/chunk";
import { resolvePointsQuery } from "../index.ts";
import { graphFromMaps, indexFromMaps } from "../../load";
import { chunk, file, sample, sampleChunks, sampleGit } from "../fixtures.ts";

describe("resolve points", () => {
  it("resolve issue GRAPH-12 hits foo decl symbol", async () => {
    const env = await resolvePointsQuery(sampleGit(), { issue: "GRAPH-12" });
    assert.equal(env.why, undefined);
    assert.equal(env.count, 1);
    assert.equal(env.hits[0]?.file, "a.js");
    assert.equal(env.hits[0]?.name, "foo");
    assert.equal(env.hits[0]?.role, "decl");
    assert.equal(env.hits[0]?.symbol, "a.js///foo/function");
  });

  it("resolve unknown issue is why no-issue", async () => {
    const env = await resolvePointsQuery(sampleGit(), { issue: "GRAPH-999" });
    assert.deepEqual(env.hits, []);
    assert.equal(env.count, 0);
    assert.equal(env.why?.reason, "no-issue");
  });

  it("resolve unknown sha is why no-issue", async () => {
    const env = await resolvePointsQuery(sampleGit(), { sha: "deadbeef" });
    assert.deepEqual(env.hits, []);
    assert.equal(env.why?.reason, "no-issue");
  });

  it("resolve sha picks graph by repo, not graphs[0]", async () => {
    const sha = "b".repeat(40);

    const first = graphFromMaps(
      { "x.js": file("x.js") },
      { "x.js": { facts: [] } },
      { root: "/r1" },
      { repo: "one" },
    );

    const second = graphFromMaps(
      { "a.js": file("a.js") },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "bar",
              symbol: "a.js///bar/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
      },
      { root: "/r2" },
      {
        repo: "two",
        gitMap: {
          commits: {},
          blame: {},
          decl_lines: {},
          sha_points: {
            [sha]: [{ file: "a.js", symbol: "a.js///bar/function" }],
          },
        },
      },
    );

    const index = indexFromMaps([first, second], { root: "/proj" });
    const env = await resolvePointsQuery(index, { sha, repo: "two" });
    assert.equal(env.why, undefined);
    assert.equal(env.count, 1);
    assert.equal(env.hits[0]?.name, "bar");
    assert.equal(env.hits[0]?.repo, "two");
  });

  it("resolve q without chunk-map is why no-semantic", async () => {
    const env = await resolvePointsQuery(sampleGit(), { q: "anything" });
    assert.deepEqual(env.hits, []);
    assert.equal(env.count, 0);
    assert.equal(env.why?.reason, "no-semantic");
  });

  it('resolve q "reject empty" hits foo in a.js with full symbol', async () => {
    const env = await resolvePointsQuery(await sampleChunks(), {
      q: "reject empty",
    });

    assert.equal(env.why, undefined);

    const hit = env.hits.find((h) => h.file === "a.js" && h.name === "foo");

    assert.equal(hit?.role, "decl");
    assert.equal(hit?.symbol, "a.js///foo/function");
    assert.equal(hit?.line, 1);
  });

  it("resolve q file without decl is hit without symbol", async () => {
    const env = await resolvePointsQuery(await sampleChunks(), {
      q: "side effect",
    });

    const hit = env.hits.find((h) => h.file === "b.js");

    assert.equal(hit?.role, "file");
    assert.equal(hit?.file, "b.js");
    assert.equal(hit?.symbol, undefined);
    assert.equal(env.hits[0]?.file, "b.js");
  });

  it("ranks stored vectors without requiring or rewarding matching text", async () => {
    const phrase = "refuse blank value";
    const embedding = await embed(phrase, { query: true });
    const base = sample();

    const graph = graphFromMaps(
      base.fileMap,
      base.factsMap,
      base.meta,
      {
        chunkMap: {
          chunks: [
            {
              file: "a.js",
              symbol: "a.js///foo/function",
              line: 1,
              span_start: 0,
              span_end: 17,
              text: "foo rejects empty",
              embedding,
            },
            {
              file: "b.js",
              line: 1,
              span_start: 0,
              span_end: phrase.length,
              text: phrase,
              embedding: embedding.map((value) => -value),
            },
          ],
        },
      },
    );

    const env = await resolvePointsQuery(graph, { q: phrase });

    assert.deepEqual(
      env.hits.map((hit) => hit.file),
      ["a.js", "b.js"],
    );

    assert.equal(env.hits[0]?.symbol, "a.js///foo/function");
  });

  it("does not fall back to matching text or build missing chunk vectors", async () => {
    const base = sample();

    const graph = graphFromMaps(
      base.fileMap,
      base.factsMap,
      base.meta,
      {
        chunkMap: {
          chunks: [
            {
              file: "a.js",
              symbol: "a.js///foo/function",
              line: 1,
              span_start: 0,
              span_end: 12,
              text: "reject empty",
            },
          ],
        },
      },
    );

    const env = await resolvePointsQuery(graph, { q: "reject empty" });

    assert.deepEqual(env.hits, []);
    assert.equal(env.count, 0);
    assert.equal(env.why?.reason, "no-semantic");
  });

  it("accepts a non-Latin semantic phrase without a lexical token gate", async () => {
    const phrase = "обработка пустого значения";
    const embedding = await embed(phrase, { query: true });
    const base = sample();

    const graph = graphFromMaps(
      base.fileMap,
      base.factsMap,
      base.meta,
      {
        chunkMap: {
          chunks: [
            {
              file: "a.js",
              symbol: "a.js///foo/function",
              line: 1,
              span_start: 0,
              span_end: 6,
              text: "opaque",
              embedding,
            },
          ],
        },
      },
    );

    const env = await resolvePointsQuery(graph, { q: phrase });

    assert.equal(env.hits[0]?.symbol, "a.js///foo/function");
  });

  it("resolve q empty string or empty chunk-map is why no-semantic", async () => {
    assert.equal(
      (await resolvePointsQuery(await sampleChunks(), { q: "  " })).why?.reason,
      "no-semantic",
    );

    const base = sample();

    const g = graphFromMaps(
      base.fileMap,
      base.factsMap,
      base.meta,
      {
        chunkMap: { chunks: [] },
      },
    );

    const env = await resolvePointsQuery(g, { q: "reject empty" });
    assert.deepEqual(env.hits, []);
    assert.equal(env.why?.reason, "no-semantic");
  });

  it("resolve q file:ts$ filters chunks before rank", async () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { foo: { file: "a.js", line: 1 } } }),
        "a.ts": file("a.ts", { exports: { foo: { file: "a.ts", line: 1 } } }),
      },
      {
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
        "a.ts": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.ts///foo/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
      },
      { root: "/proj" },
      {
        chunkMap: {
          chunks: [
            await chunk(
              "a.js",
              "foo rejects empty",
              { symbol: "a.js///foo/function" },
            ),
            await chunk(
              "a.ts",
              "foo rejects empty",
              { symbol: "a.ts///foo/function" },
            ),
          ],
        },
      },
    );

    const env = await resolvePointsQuery(g, { q: "reject empty file:ts$" });
    assert.ok(env.hits.some((h) => h.file === "a.ts" && h.name === "foo"));
    assert.ok(env.hits.every((h) => /ts$/.test(h.file)));
    assert.ok(!env.hits.some((h) => h.file === "a.js"));
  });

  it("resolve limit 500 returns cursor and the next cursor continues the list", async () => {
    const n = 501;
    const facts = [];
    const points = [];

    for (let i = 0; i < n; i++) {
      const symbol = `a.js///f${i}/function`;

      facts.push({
        role: "decl" as const,
        name: `f${i}`,
        symbol,
        line: i + 1,
        declKind: "function" as const,
      });

      points.push({ file: "a.js", symbol });
    }

    const sha = "a".repeat(40);

    const g = graphFromMaps(
      { "a.js": file("a.js") },
      { "a.js": { facts } },
      { root: "/proj" },
      {
        gitMap: {
          commits: {},
          blame: {},
          decl_lines: {},
          sha_points: { [sha]: points },
        },
      },
    );

    const page = await resolvePointsQuery(g, { sha, limit: 500 });
    assert.equal(page.hits.length, 500);
    assert.equal(page.truncated, true);
    assert.equal(page.cursor, 500);
    assert.equal(page.hits[0]?.name, "f0");
    assert.equal(page.hits[499]?.name, "f499");

    const rest = await resolvePointsQuery(g, {
      sha,
      limit: 500,
      cursor: page.cursor,
    });

    assert.equal(rest.hits.length, 1);
    assert.equal(rest.hits[0]?.name, "f500");
    assert.equal(rest.truncated, undefined);
    assert.equal(rest.cursor, undefined);
    assert.equal(rest.why, undefined);
  });
});
