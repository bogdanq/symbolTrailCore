import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { graphQuery } from "../index.ts";
import { sample, sampleChunks, sampleTestTag } from "../fixtures.ts";

describe("graph include similar", () => {
  it("graph include similar is neighbor key not sites", async () => {
    const env = graphQuery(await sampleChunks(), {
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

    assert.ok(
      env.sites.every(
        (s) => s.role === "call" || s.role === "ref" || s.role === "import",
      ),
    );

    assert.ok(env.sites.every((s) => !("score" in s)));
    assert.ok(!env.sites.some((s) => s.role === "decl"));
  });

  it("compact keeps similar hints from ready vectors", () => {
    const graph = sample();

    graph.chunkMap = {
      chunks: [
        { file: "a.js", symbol: "a.js///foo/function" },
        { file: "b.js" },
      ].map((point) => ({
        ...point,
        line: 1,
        span_start: 0,
        span_end: 1,
        text: "x",
        embedding: [1, 0],
      })),
    };

    const query = { file: "a.js", symbol: "foo", include: ["similar"] };
    const full = graphQuery(graph, query);
    const compact = graphQuery(graph, { ...query, format: "compact" });

    assert.ok(compact.sites.length > 0);
    assert.ok(compact.similar?.some((hit) => hit.file === "b.js"));
    assert.deepEqual(compact.similar, full.similar);
  });

  it("graph include similar without chunk-map omits similar", async () => {
    const env = graphQuery(sample(), {
      file: "a.js",
      symbol: "foo",
      include: ["similar"],
    });

    assert.equal(env.similar, undefined);
    assert.ok(env.sites.length > 0);
  });

  it("similar hides test-file chunks unless include test", async () => {
    const g = await sampleTestTag();

    const hidden = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      include: ["similar"],
    });

    assert.ok(hidden.similar?.some((s) => s.file === "b.js"));
    assert.ok((hidden.similar ?? []).every((s) => s.file !== "a.test.js"));

    const shown = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      include: ["similar", "test"],
    });

    assert.ok(shown.similar?.some((s) => s.file === "a.test.js"));
  });
});
