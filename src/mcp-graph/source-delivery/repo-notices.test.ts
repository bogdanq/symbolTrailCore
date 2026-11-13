import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../dispatch.ts";
import { parseMcpCall } from "../cli/parse-call.ts";
import { withIntegrationFixture } from "../facts-query/card/repo-groups/integration-fixture.ts";
import { SourceDeliverySession } from "./session.ts";

it("places notices in their inherited and foreign repository groups", () => {
  return withIntegrationFixture(
    "js",
    2,
    async ({ sql }) => {
      const session = new SourceDeliverySession();

      const request = (tool: string, query: Record<string, unknown>) =>
        runCardTool(
          sql,
          tool,
          { queries: [query] },
          session,
        );

      await request("shape", {
        name: "target",
        file: "src/host.js",
        repo: "beta",
      });

      await request("callees", {
        file: "src/target.js",
        symbol: "target",
        repo: "alpha",
      });

      const query = { file: "src/host.js", symbol: "host", repo: "beta" };
      const first = await request("callees", query);
      const foreign = first.indexOf("\nrepo alpha\n");

      const ownNotice = first.indexOf("\n context already delivered 4-5\n");

      const foreignNotice = first.indexOf(
        "\n[SOURCE] src/target.js\n context already delivered 1",
      );

      assert.ok(ownNotice >= 0 && ownNotice < foreign, first);

      assert.ok(ownNotice < first.indexOf("\n[SOURCE] src/local.js\n"), first);

      assert.ok(foreignNotice > foreign, first);
      assert.match(first, /via target src\/host\.js:4 repo beta/);

      assert.doesNotMatch(
        first,
        /context already delivered .* repo (?:alpha|beta)/,
      );

      const repeated = await request("callees", { ...query, more: "all" });
      const alpha = repeated.indexOf("\nrepo alpha\n");

      assert.ok(
        repeated.indexOf(
          "[SOURCE] src/host.js\n context already delivered 1-7",
        ) < alpha,
      );

      assert.ok(
        repeated.indexOf(
          "[SOURCE] src/local.js\n context already delivered 1",
        ) < alpha,
      );

      assert.match(
        repeated.slice(alpha),
        /^\[SOURCE\] src\/target\.js\n context already delivered 1$/m,
      );

      assert.doesNotMatch(repeated, /context already delivered .*src\//);
    },
  );
});

it("keeps identical snippet paths in distinct repository groups with all", () => {
  return withIntegrationFixture(
    "js",
    2,
    async ({ sql }) => {
      const session = new SourceDeliverySession();
      const query = { name: "target", file: "src/host.js" };

      await runCardTool(
        sql,
        "shape",
        { queries: [query] },
        session,
      );

      const text = await runCardTool(
        sql,
        "shape",
        { queries: [{ ...query, more: "all" }] },
        session,
      );

      const alpha = text.indexOf("\nrepo alpha\n");
      const beta = text.indexOf("\nrepo beta\n");
      assert.ok(alpha >= 0 && beta > alpha, text);

      assert.match(
        text.slice(alpha, beta),
        /^   context already delivered 4-5$/m,
      );

      assert.match(text.slice(beta), /^   context already delivered 4-5$/m);

      assert.doesNotMatch(text, /target\(\);|target\(1\);/);
    },
  );
});

it("keeps generated open commands valid at repository boundaries", () => {
  return withIntegrationFixture(
    "js",
    2,
    async ({ sql }) => {
      const text = await runCardTool(
        sql,
        "map",
        { queries: [{ prefix: "src/target.js", repo: "alpha", more: "all" }] },
        new SourceDeliverySession(),
      );

      const open = text
        .split("\n")
        .map((line) => line.trim())
        .find((line) => line.startsWith("open "));

      assert.ok(open, text);
      const call = parseMcpCall(open.slice(5));
      assert.ok(!("error" in call), open);
      assert.equal(call.tool, "callers");

      assert.deepEqual(call.args, {
        queries: [{ file: "src/target.js", symbol: "target", repo: "alpha" }],
      });
    },
  );
});
