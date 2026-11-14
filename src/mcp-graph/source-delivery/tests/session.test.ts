import assert from "node:assert/strict";
import { it } from "node:test";
import { cardCache } from "../../cache/card-cache.ts";
import { runCardRuntime } from "../../card-runtime.ts";
import { callersCard } from "../../facts-query/card/callers/card.ts";
import { indexFromMaps } from "../../load.ts";
import { graphFromSources } from "../../prepared-delivery/fixture.ts";
import { PARENT, sourceClient, withSourceSession } from "./fixture.ts";

it("keeps MCP instances separate and deduplicates source with the all selector", () => {
  return withSourceSession({ "a.js": PARENT }, async ({ graph, request }) => {
    const two = sourceClient(graph);
    const query = { file: "a.js", symbol: "a" };

    assert.match(await request("callers", query), /PARENT_BODY/);
    assert.match(await two.request("callers", query), /PARENT_BODY/);
    assert.doesNotMatch(await request("callers", query), /PARENT_BODY/);

    assert.doesNotMatch(
      await request("callers", { ...query, more: "all" }),
      /PARENT_BODY/,
    );

    assert.doesNotMatch(await request("callers", query), /PARENT_BODY/);
    assert.doesNotMatch(await two.request("callers", query), /PARENT_BODY/);

    assert.match(
      await sourceClient(graph).request("callers", query),
      /PARENT_BODY/,
    );
  });
});

it("serializes concurrent queries within an MCP instance without sharing source across instances", () => {
  return withSourceSession({ "a.js": PARENT }, async ({ graph, request }) => {
    const [first, second, independent] = await Promise.all([
      request("callers", { file: "a.js", symbol: "a" }),
      request("callers", { file: "a.js", symbol: "b" }),
      sourceClient(graph).request("callers", { file: "a.js", symbol: "a" }),
    ]);

    assert.match(first, /PARENT_BODY/);
    assert.doesNotMatch(second, /PARENT_BODY/);
    assert.match(independent, /PARENT_BODY/);
  });
});

it("keeps identical file paths and source text in separate repository scopes", () => {
  return withSourceSession({ "a.js": PARENT }, async ({ root, graph: one }) => {
    const two = graphFromSources(root, { "a.js": PARENT });
    one.repo = "one";
    two.repo = "two";

    const index = indexFromMaps([one, two], {
      root,
      version: "separate-repos",
    });

    const { request } = sourceClient(index);
    const query = { file: "a.js", symbol: "a" };

    assert.match(
      await request("callers", { ...query, repo: "one" }),
      /PARENT_BODY/,
    );

    assert.match(
      await request("callers", { ...query, repo: "two" }),
      /PARENT_BODY/,
    );

    assert.doesNotMatch(
      await request("callers", { ...query, repo: "one" }),
      /PARENT_BODY/,
    );

    assert.doesNotMatch(
      await request("callers", { ...query, repo: "two" }),
      /PARENT_BODY/,
    );
  });
});

it("shares delivered lines inside a batch and rolls back coverage if the batch throws", () => {
  const source =
    "function a() {}\nfunction b() {}\nfunction parent() {\n  a();\n  b();\n  return 'BATCH_BODY';\n}";

  return withSourceSession(
    { "a.js": source },
    async ({ graph, session, request }) => {
      const queries = [
        { file: "a.js", symbol: "a" },
        { file: "a.js", symbol: "b" },
      ];

      await assert.rejects(
        runCardRuntime(
          graph,
          "callers",
          queries,
          (src, _name, args) => {
            if (args.symbol === "b") throw new Error("later query failed");

            return callersCard(src, { file: "a.js", symbol: "a" });
          },
          session,
        ),
        /later query failed/,
      );

      const response = await request("callers", ...queries);
      const blocks = response.split(/^\[2\]\n/m);

      assert.equal(blocks.length, 2);
      assert.match(blocks[0], /BATCH_BODY/);
      assert.doesNotMatch(blocks[1], /BATCH_BODY/);
      assert.match(blocks[1], /context already delivered/);
    },
  );
});

it("retains delivered coverage when the computational cache is cleared", () => {
  return withSourceSession({ "a.js": PARENT }, async ({ request }) => {
    const query = { file: "a.js", symbol: "a" };
    assert.match(await request("callers", query), /PARENT_BODY/);
    cardCache.clear();

    const repeated = await request("callers", query);
    assert.doesNotMatch(repeated, /PARENT_BODY/);
    assert.match(repeated, /context already delivered 3-7/);
  });
});

it("retains early files throughout the session after delivering more than 1024 files", () => {
  const sources = Object.fromEntries(
    Array.from({ length: 1025 }, (_, index) => [
      `file-${String(index).padStart(4, "0")}.js`,
      "a();",
    ]),
  );

  sources["api.js"] = "function a() {}";

  return withSourceSession(sources, async ({ request, finish }) => {
    const response = await request("callers", {
      file: "api.js",
      symbol: "a",
      more: "all",
    });

    const delivered = await finish(response);
    assert.match(delivered, /file-0000\.js/);
    assert.match(delivered, /file-1024\.js/);

    const repeated = await request("callers", {
      file: "api.js",
      symbol: "a",
      more: "file-0000.js",
    });

    assert.doesNotMatch(repeated, /a\(\);/);
    assert.match(repeated, /context already delivered 1/);
  });
});
