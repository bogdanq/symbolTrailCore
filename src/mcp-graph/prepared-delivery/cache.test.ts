import { sourceRanges } from "../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFiles } from "../facts-query/card/fixture.ts";
import { preparedCardCache } from "../facts-query/card/shared/delivery/prepared-cache.ts";
import { ageCardCache, cardBuildCount } from "../facts-query/model-cache.ts";
import {
  sourceCode,
  graphFromSources,
  part,
  initial,
  replay,
  drain,
  PAYLOAD_CHARS,
} from "./fixture.ts";

it("builds one prepared card for a complete public delivery chain", () => {
  const source = sourceCode();

  return withFiles({ "a.js": source }, async (root) => {
    const graph = graphFromSources(root, { "a.js": source });
    const before = preparedCardCache.stats();
    const received = await drain(graph, await initial(graph));
    const after = preparedCardCache.stats();

    assert.ok(received.pages > 2);
    assert.equal(after.builds - before.builds, 1);
    assert.equal(after.hits - before.hits, received.pages - 1);
    assert.deepEqual(sourceRanges(received.text, "a.js"), ["source a.js:1-3"]);
    assert.ok(received.text.includes("x".repeat(PAYLOAD_CHARS)));
    assert.match(received.text, /BODY_END_A/);
    assert.doesNotMatch(received.text, /OUTSIDE_A/);
  });
});

it("restarts a prepared continuation when the index publication changes", () => {
  const source = sourceCode();

  return withFiles({ "a.js": source }, async (root) => {
    const graph = graphFromSources(root, { "a.js": source });
    const request = part(await initial(graph)).next;

    assert.ok(request);

    graph.meta.version = "changed-publication";

    assert.match(
      await replay(graph, request),
      /^view-changed:.*\nrestart context\(.*direction: "outgoing".*symbol: "selected"/,
    );
  });
});

it("rebuilds a portable tail after prepared-card eviction", () => {
  const source = sourceCode();

  return withFiles({ "a.js": source }, async (root) => {
    const graph = graphFromSources(root, { "a.js": source });
    const request = part(await initial(graph)).next;

    assert.ok(request);

    const expected = await replay(graph, request);

    preparedCardCache.clear();

    const before = preparedCardCache.stats();

    assert.equal(await replay(graph, request), expected);
    assert.equal(preparedCardCache.stats().builds - before.builds, 1);
  });
});

it("rebuilds an expired query model before accepting an unchanged prepared tail", () => {
  const source = sourceCode();

  return withFiles({ "a.js": source }, async (root) => {
    const graph = graphFromSources(root, { "a.js": source });
    const request = part(await initial(graph)).next;

    assert.ok(request);

    const expected = await replay(graph, request);
    const buildsBefore = cardBuildCount(graph);
    const before = preparedCardCache.stats();

    ageCardCache(graph, 0);

    assert.equal(await replay(graph, request), expected);
    assert.equal(cardBuildCount(graph) - buildsBefore, 1);
    assert.equal(preparedCardCache.stats().builds - before.builds, 1);
    assert.equal(preparedCardCache.stats().hits - before.hits, 0);
  });
});

it("rebuilds unversioned mutable maps before validating a delivery tail", () => {
  const source = sourceCode();

  return withFiles({ "a.js": source }, async (root) => {
    const graph = graphFromSources(root, { "a.js": source });

    delete graph.meta.version;

    const request = part(await initial(graph)).next;

    assert.ok(request);

    const declaration = graph.factsMap["a.js"].facts.find(
      (fact) => fact.role === "decl" && fact.name === "selected",
    );

    assert.ok(declaration);
    assert.equal(typeof declaration.span_end, "number");

    declaration.span_end = declaration.span_end! - 1;

    const before = preparedCardCache.stats();

    assert.match(
      await replay(graph, request),
      /^view-changed:.*\nrestart context\(.*direction: "outgoing".*symbol: "selected"/,
    );

    assert.equal(preparedCardCache.stats().builds - before.builds, 1);
    assert.equal(preparedCardCache.stats().hits - before.hits, 0);
  });
});
