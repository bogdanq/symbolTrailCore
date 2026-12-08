import assert from "node:assert/strict";
import { it } from "node:test";
import { cardCache } from "../../cache/card-cache.ts";
import { runCardRuntime } from "../../card-runtime.ts";
import { contextCard } from "../../facts-query/card/context/index.ts";
import { indexFromMaps } from "../../load.ts";
import { graphFromSources } from "../../prepared-delivery/fixture.ts";
import { PARENT, sourceClient, withSourceSession } from "./fixture.ts";

it("keeps MCP instances separate and deduplicates source with the all selector", () => {
  return withSourceSession({ "a.js": PARENT }, async ({ graph, request }) => {
    const two = sourceClient(graph);
    const query = { file: "a.js", symbol: "parent" };

    assert.match(await request("context", query), /PARENT_BODY/);
    assert.match(await two.request("context", query), /PARENT_BODY/);
    assert.doesNotMatch(await request("context", query), /PARENT_BODY/);

    assert.doesNotMatch(
      await request("context", { ...query, more: "all" }),
      /PARENT_BODY/,
    );

    assert.doesNotMatch(await request("context", query), /PARENT_BODY/);
    assert.doesNotMatch(await two.request("context", query), /PARENT_BODY/);

    assert.match(
      await sourceClient(graph).request("context", query),
      /PARENT_BODY/,
    );
  });
});

it("serializes concurrent queries within an MCP instance without sharing source across instances", () => {
  return withSourceSession({ "a.js": PARENT }, async ({ graph, request }) => {
    const [first, second, independent] = await Promise.all([
      request("context", { file: "a.js", symbol: "parent" }),
      request("context", {
        file: "a.js",
        symbol: "parent",
        direction: "outgoing",
      }),
      sourceClient(graph).request("context", {
        file: "a.js",
        symbol: "parent",
      }),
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
    const query = { file: "a.js", symbol: "parent" };

    assert.match(
      await request("context", { ...query, repo: "one" }),
      /PARENT_BODY/,
    );

    assert.match(
      await request("context", { ...query, repo: "two" }),
      /PARENT_BODY/,
    );

    assert.doesNotMatch(
      await request("context", { ...query, repo: "one" }),
      /PARENT_BODY/,
    );

    assert.doesNotMatch(
      await request("context", { ...query, repo: "two" }),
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
        { file: "a.js", symbol: "parent" },
        { file: "a.js", symbol: "parent", direction: "outgoing" },
      ];

      await assert.rejects(
        runCardRuntime(
          graph,
          "context",
          queries,
          (src, _name, args) => {
            if (args.direction === "outgoing")
              throw new Error("later query failed");

            return contextCard(src, {
              file: "a.js",
              symbol: "parent",
              direction: "both",
              more: undefined,
            });
          },
          session,
        ),
        /later query failed/,
      );

      const response = await request("context", ...queries);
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
    const query = { file: "a.js", symbol: "parent" };
    assert.match(await request("context", query), /PARENT_BODY/);
    cardCache.clear();

    const repeated = await request("context", query);
    assert.doesNotMatch(repeated, /PARENT_BODY/);
    assert.match(repeated, /context already delivered 3-7/);
  });
});

it("retains early files throughout the session after delivering more than 1024 files", () => {
  const sources = Object.fromEntries(
    Array.from({ length: 1025 }, (_, index) => [
      `file-${String(index).padStart(4, "0")}.js`,
      "function item() {}",
    ]),
  );

  return withSourceSession(sources, async ({ request }) => {
    const queries = Object.keys(sources).map((file) => ({
      file,
      symbol: "item",
    }));

    for (let index = 0; index < queries.length; index += 8) {
      const shown = await request(
        "context",
        ...queries.slice(index, index + 8),
      );

      assert.match(shown, /^1 function item\(\) \{\}$/m);
    }

    const repeated = await request("context", queries[0]!);
    assert.doesNotMatch(repeated, /^1 function item/m);
    assert.match(repeated, /^ context already delivered 1$/m);
  });
});
