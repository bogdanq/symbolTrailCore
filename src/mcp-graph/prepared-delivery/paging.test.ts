import assert from "node:assert/strict";
import { it } from "node:test";
import { withFiles } from "../facts-query/card/fixture.ts";
import { preparedCardCache } from "../facts-query/card/shared/delivery/prepared-cache.ts";
import { parseMcpCall } from "../cli/parse-call.ts";
import { runCardTool } from "../dispatch.ts";
import { setCardLimits } from "../facts-query/card/shared/limits.ts";
import {
  sourceCode,
  graphFromSources,
  part,
  initial,
  replay,
  drain,
  QUERY,
} from "./fixture.ts";

it("shares a prepared card within a batch and accepts its token alone or in another batch", () => {
  const source = sourceCode();

  return withFiles({ "a.js": source }, async (root) => {
    const graph = graphFromSources(root, { "a.js": source });
    const before = preparedCardCache.stats();

    const text = await runCardTool(
      graph,
      "context",
      { queries: Array.from({ length: 8 }, () => QUERY) },
    );

    assert.ok(text.length <= 16_000);

    const blocks = text.split(/^\[\d+\]\n/gm).slice(1);

    assert.equal(blocks.length, 8);
    assert.equal(new Set(blocks.map((block) => block.trimEnd())).size, 1);
    assert.equal(preparedCardCache.stats().builds - before.builds, 1);
    assert.equal(preparedCardCache.stats().hits - before.hits, 7);

    const first = part(blocks[0]!.trimEnd());

    assert.ok(first.next);

    const resumed = await drain(graph, await replay(graph, first.next));
    const expected = await drain(graph, await initial(graph));

    assert.equal(first.body + resumed.text, expected.text);

    const query = (first.next.args.queries as Record<string, unknown>[])[0]!;

    const otherBatch = await runCardTool(
      graph,
      "context",
      { queries: [query, QUERY] },
    );

    const continued = part(
      otherBatch
        .split(/^\[2\]\n/m)[0]!
        .replace(/^\[1\]\n/, "")
        .trimEnd(),
    );

    assert.equal(continued.start, first.body.length);

    const suffix = continued.next
      ? (await drain(graph, await replay(graph, continued.next))).text
      : "";

    assert.equal(continued.body + suffix, resumed.text);
  });
});

it("separates original address-page selectors in the prepared-card key", () => {
  const source = sourceCode();

  return withFiles({ "a.js": source }, async (root) => {
    const graph = graphFromSources(root, { "a.js": source });
    const before = preparedCardCache.stats();

    part(await initial(graph));
    part(await initial(graph, { ...QUERY, more: "all" }));

    assert.equal(preparedCardCache.stats().builds - before.builds, 2);
  });
});

it("prepares distinct logical address pages and reuses each page's delivery tail", () => {
  const sources = {
    "a.js": "function selected() {}",
    "first.js": sourceCode("selected();").replace(
      "function selected()",
      "function first()",
    ),
    "second.js": sourceCode("selected();").replace(
      "function selected()",
      "function second()",
    ),
  };

  return withFiles(sources, async (root) => {
    const graph = graphFromSources(root, sources);

    setCardLimits(graph, { CONTEXT_INCOMING_LIST: 1 });

    const before = preparedCardCache.stats();

    const first = await drain(
      graph,
      await initial(graph, {
        file: "a.js",
        symbol: "selected",
        direction: "incoming",
      }),
    );

    assert.match(first.text, /^ first\.js:2:3 call selected\b/m);
    assert.doesNotMatch(first.text, /^ second\.js:2:3 call selected\b/m);

    const address = first.text
      .split("\n")
      .find((line) => line.startsWith("page context("));

    assert.ok(address, first.text.slice(-1000));

    const request = parseMcpCall(address.slice(5));

    assert.ok(!("error" in request), address);

    const query = (request.args.queries as Record<string, unknown>[])[0]!;

    assert.match(String(query.more), /^page:2\./);

    const second = await drain(graph, await replay(graph, request));

    assert.match(second.text, /^ second\.js:2:3 call selected\b/m);
    assert.doesNotMatch(second.text, /^ first\.js:2:3 call selected\b/m);
    assert.ok(first.pages > 1 && second.pages > 1);
    assert.equal(preparedCardCache.stats().builds - before.builds, 2);

    assert.equal(
      preparedCardCache.stats().hits - before.hits,
      first.pages + second.pages - 2,
    );
  });
});

it("revalidates a prepared tail when address-page limits change", () => {
  const sources = {
    "a.js": sourceCode("first(); second();"),
    "first.js": "function first() { return 1; }",
    "second.js": "function second() { return 2; }",
  };

  return withFiles(sources, async (root) => {
    const graph = graphFromSources(root, sources);
    const request = part(await initial(graph)).next;

    assert.ok(request);

    const before = preparedCardCache.stats();

    setCardLimits(graph, { CONTEXT_OUTGOING_LIST: 1 });

    assert.match(
      await replay(graph, request),
      /^view-changed:.*\nrestart context/,
    );

    assert.equal(preparedCardCache.stats().builds - before.builds, 1);
    assert.equal(preparedCardCache.stats().hits - before.hits, 0);
  });
});
