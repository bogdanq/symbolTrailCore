import assert from "node:assert/strict";
import { it } from "node:test";
import { withFiles } from "../facts-query/card/fixture.ts";
import { preparedCardCache } from "../facts-query/card/shared/delivery/prepared-cache.ts";
import * as fs from "node:fs";
import {
  sourceCode,
  graphFromSources,
  part,
  initial,
  replay,
} from "./fixture.ts";

it("detects a same-size source edit with an unchanged mtime before replaying a cached tail", () => {
  const source = sourceCode();

  return withFiles({ "a.js": source }, async (root, absolute) => {
    const graph = graphFromSources(root, { "a.js": source });
    const timestamp = new Date("2026-01-01T00:00:00Z");

    fs.utimesSync(
      absolute["a.js"],
      timestamp,
      timestamp,
    );

    const request = part(await initial(graph)).next;

    assert.ok(request);

    const stat = fs.statSync(absolute["a.js"]);
    const before = preparedCardCache.stats();

    fs.writeFileSync(
      absolute["a.js"],
      source.replace("BODY_END_A", "BODY_END_B"),
    );

    fs.utimesSync(
      absolute["a.js"],
      timestamp,
      timestamp,
    );

    const changed = fs.statSync(absolute["a.js"]);

    assert.equal(changed.size, stat.size);
    assert.equal(changed.mtimeMs, stat.mtimeMs);

    const text = await replay(graph, request);

    assert.match(
      text,
      /^view-changed:.*\nrestart context\(.*direction: "outgoing".*symbol: "selected"/,
    );

    assert.equal(preparedCardCache.stats().builds - before.builds, 1);
  });
});

it("rebuilds after a dependency edit outside the delivered declaration without rejecting its tail", () => {
  const source = sourceCode();

  return withFiles({ "a.js": source }, async (root, absolute) => {
    const graph = graphFromSources(root, { "a.js": source });
    const request = part(await initial(graph)).next;

    assert.ok(request);

    const expected = await replay(graph, request);
    const before = preparedCardCache.stats();

    fs.writeFileSync(
      absolute["a.js"],
      source.replace("OUTSIDE_A", "OUTSIDE_B"),
    );

    const received = await replay(graph, request);

    assert.equal(received, expected);
    assert.equal(preparedCardCache.stats().builds - before.builds, 1);
    assert.doesNotMatch(received, /view-changed/);
  });
});

it("rebuilds when a previously missing source dependency appears", () => {
  const sources = {
    "a.js": sourceCode("target();"),
    "target.js": "function target() { return 1; }",
  };

  return withFiles(sources, async (root, absolute) => {
    const graph = graphFromSources(root, sources);

    fs.unlinkSync(absolute["target.js"]);

    const request = part(await initial(graph)).next;

    assert.ok(request);

    const before = preparedCardCache.stats();

    fs.writeFileSync(absolute["target.js"], sources["target.js"]);

    const text = await replay(graph, request);

    assert.match(
      text,
      /^view-changed:.*\nrestart context\(.*direction: "outgoing".*symbol: "selected"/,
    );

    assert.equal(preparedCardCache.stats().builds - before.builds, 1);
  });
});
