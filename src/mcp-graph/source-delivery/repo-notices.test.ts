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

      await request("context", {
        file: "src/host.js",
        symbol: "host",
        repo: "beta",
      });

      await request("context", {
        file: "src/target.js",
        symbol: "target",
        repo: "alpha",
      });

      const queries = [
        {
          file: "src/host.js",
          symbol: "host",
          repo: "beta",
          direction: "outgoing",
        },
        {
          file: "src/target.js",
          symbol: "target",
          repo: "alpha",
          direction: "incoming",
        },
      ];

      const repeated = await runCardTool(
        sql,
        "context",
        { queries },
        session,
      );

      const [own, foreign] = repeated.split(/^\[\d+\]\n/gm).slice(1);

      assert.match(
        own!,
        /^repo beta\n(?:(?!^repo ).*\n)*?\[SOURCE\] src\/host\.js\n context already delivered 1-7$/m,
      );

      assert.match(
        foreign!,
        /^repo beta\n(?:(?!^repo ).*\n)*?\[SOURCE\] src\/host\.js\n context already delivered 1-7$/m,
      );

      assert.match(own!, /call target.*→ target src\/target\.js:1.*repo alpha/);
      assert.doesNotMatch(own!, /^\[SOURCE\] src\/(?:target|local)\.js$/m);

      assert.doesNotMatch(repeated, /context already delivered .*repo/);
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
      assert.equal(call.tool, "context");

      assert.deepEqual(call.args, {
        queries: [
          {
            file: "src/target.js",
            symbol: "target",
            repo: "alpha",
            direction: "incoming",
          },
        ],
      });
    },
  );
});
