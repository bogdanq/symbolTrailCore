import assert from "node:assert/strict";
import { it } from "node:test";
import { part } from "../../prepared-delivery/fixture.ts";
import { PARENT } from "./fixture.ts";
import { callMcp, withMcpFixture } from "./mcp-fixture.ts";

it(
  "deduplicates real MCP responses per instance, including the all selector",
  { timeout: 30_000 },
  () => {
    return withMcpFixture({ "a.js": PARENT }, async ({ connect }) => {
      const client = await connect();
      const queryA = { queries: [{ file: "a.js", symbol: "a" }] };
      const queryB = { queries: [{ file: "a.js", symbol: "b" }] };

      const first = await callMcp(
        client,
        "callers",
        queryA,
      );

      const second = await callMcp(
        client,
        "callers",
        queryB,
      );

      assert.match(first, /PARENT_BODY/);
      assert.doesNotMatch(second, /PARENT_BODY/);

      assert.match(
        second,
        /^\[SOURCE\] a\.js\n context already delivered 3-7$/m,
      );

      assert.match(second, /context already delivered 3-7/);
      assert.match(second, /callers=1/);

      const all = await callMcp(
        client,
        "callers",
        {
          queries: [{ file: "a.js", symbol: "b", more: "all" }],
        },
      );

      assert.doesNotMatch(all, /PARENT_BODY/);

      assert.match(all, /^\[SOURCE\] a\.js\n context already delivered 3-7$/m);

      assert.match(all, /context already delivered 3-7/);

      assert.doesNotMatch(
        await callMcp(
          client,
          "callers",
          queryA,
        ),
        /PARENT_BODY/,
      );

      assert.match(
        await callMcp(
          await connect(),
          "callers",
          {
            queries: [{ file: "a.js", symbol: "a", more: "all" }],
          },
        ),
        /PARENT_BODY/,
      );
    });
  },
);

it(
  "preserves one-shot CLI output and source coverage within CLI batches",
  { timeout: 30_000 },
  () => {
    return withMcpFixture({ "a.js": PARENT }, async ({ connect, cli }) => {
      const client = await connect();
      const query = { queries: [{ file: "a.js", symbol: "a" }] };

      const first = await callMcp(
        client,
        "callers",
        query,
      );

      const result = cli(query);

      assert.equal(
        result.status,
        0,
        result.stderr,
      );

      assert.equal(result.stdout.trimEnd(), first);

      const all = cli({
        queries: [
          { file: "a.js", symbol: "a", more: "all" },
          { file: "a.js", symbol: "b", more: "all" },
        ],
      });

      assert.equal(
        all.status,
        0,
        all.stderr,
      );

      assert.equal((all.stdout.match(/PARENT_BODY/g) ?? []).length, 1);
      assert.equal((all.stdout.match(/^\[SOURCE\] a\.js/gm) ?? []).length, 2);
      assert.match(all.stdout, /context already delivered 3-7/);
    });
  },
);

it(
  "replays real MCP pages with queries-only continuations and tracks delivered lines",
  { timeout: 30_000 },
  () => {
    const long = `function selected() {\n  return '${"x".repeat(24_000)}TRANSPORT_END';\n}`;

    return withMcpFixture({ "long.js": long }, async ({ connect }) => {
      const client = await connect();
      const args = { queries: [{ file: "long.js", symbol: "selected" }] };

      let response = await callMcp(
        client,
        "callees",
        args,
      );

      let combined = "";

      for (let page = 0; page < 10; page++) {
        const fragment = part(response);
        combined += fragment.body;

        if (!fragment.next) break;

        assert.deepEqual(Object.keys(fragment.next.args), ["queries"]);

        response = await callMcp(
          client,
          fragment.next.tool,
          fragment.next.args,
        );

        assert.equal(
          await callMcp(
            client,
            fragment.next.tool,
            fragment.next.args,
          ),
          response,
        );
      }

      assert.match(combined, /TRANSPORT_END/);

      assert.doesNotMatch(
        await callMcp(
          client,
          "callees",
          args,
        ),
        /TRANSPORT_END/,
      );
    });
  },
);
