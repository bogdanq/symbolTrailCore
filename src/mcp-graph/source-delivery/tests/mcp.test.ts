import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../cli/parse-call.ts";
import { part } from "../../prepared-delivery/fixture.ts";
import { PARENT } from "./fixture.ts";
import { callMcp, withMcpFixture } from "./mcp-fixture.ts";

it(
  "paginates both context directions and reuses source across them in one MCP session",
  { timeout: 30_000 },
  () => {
    const sources = {
      "target.js": [
        "function helper() {}",
        "function selected() {",
        ...Array.from({ length: 30 }, () => "  helper();"),
        "  return 'SELECTED_BODY';",
        "}",
        "function consumer() {",
        ...Array.from({ length: 30 }, () => "  selected();"),
        "}",
      ].join("\n"),
    };

    return withMcpFixture(sources, async ({ connect, cli }) => {
      const client = await connect();
      const query = { file: "target.js", symbol: "selected" };
      const args = { queries: [query] };

      const first = await callMcp(
        client,
        "context",
        args,
      );

      assert.ok(first.length <= 16_000);
      assert.match(first, /^incoming 30 files=\d+$/m);
      assert.match(first, /^outgoing 30$/m);
      assert.match(first, /^\[SOURCE\] target\.js$/m);
      assert.match(first, /SELECTED_BODY/);

      assert.match(first, /^selection 0\+24\/60 partial$/m);

      const places = (text: string) =>
        text.split("\n").flatMap((line) => {
          const locations = line.match(/^ +((?:\d+:\d+ *)+) call /)?.[1];

          return locations?.trim().split(" ") ?? [];
        });

      const seen = places(first);
      let text = first;

      for (const shown of [48, 60]) {
        const pages = text
          .split("\n")
          .filter((line) => line.startsWith("page "));

        assert.equal(
          pages.length,
          1,
          text,
        );

        const page = parseMcpCall(pages[0]!.slice(5));
        assert.ok(!("error" in page));
        assert.equal(page.tool, "context");

        const [selection] = page.args.queries as [
          { direction: string; more: string },
        ];

        assert.equal(selection.direction, "both");

        text = await callMcp(
          client,
          page.tool,
          page.args,
        );

        assert.match(text, /^incoming 30 files=\d+$/m);
        assert.match(text, /^outgoing 30$/m);

        assert.match(
          text,
          /^\[SOURCE\] target\.js\n context already delivered 2-66$/m,
        );

        assert.doesNotMatch(text, /SELECTED_BODY/);

        seen.push(...places(text));
        assert.equal(seen.length, shown);
        assert.equal(new Set(seen).size, shown);

        assert.equal(
          await callMcp(
            client,
            page.tool,
            page.args,
          ),
          text,
        );

        const changed = await client.callTool({
          name: "context",
          arguments: { queries: [{ ...selection, direction: "incoming" }] },
        });

        assert.match(JSON.stringify(changed), /view-changed/);
      }

      assert.doesNotMatch(text, /^page /m);

      const result = cli(args);

      assert.equal(
        result.status,
        0,
        result.stderr,
      );

      assert.equal(result.stdout.trimEnd(), first);
    });
  },
);

it(
  "keeps find and inventory outside source coverage and reuses explicit context",
  { timeout: 30_000 },
  () =>
    withMcpFixture({ "a.js": PARENT }, async ({ connect, cli }) => {
      const client = await connect();
      const inventory = { queries: [{ file: "a.js" }] };

      const contents = await callMcp(
        client,
        "context",
        inventory,
      );

      assert.match(contents, /^a\.js decls=3$/m);
      assert.match(contents, /parent \(\) =>/);
      assert.doesNotMatch(contents, /^\s+open context/m);

      const find = await callMcp(
        client,
        "find",
        { queries: [{ file: "a.js", line: 2 }] },
      );

      assert.match(find, /^points=1 files=1$/m);
      assert.doesNotMatch(find, /PARENT_BODY/);

      const target = { queries: [{ file: "a.js", symbol: "parent" }] };

      const selected = await callMcp(
        client,
        "context",
        target,
      );

      assert.match(selected, /^context parent /);
      assert.match(selected, /PARENT_BODY/);

      const repeated = await callMcp(
        client,
        "context",
        target,
      );

      assert.match(
        repeated,
        /^\[SOURCE\] a\.js\n context already delivered 3-7$/m,
      );

      assert.doesNotMatch(repeated, /PARENT_BODY/);

      const fresh = cli(target);

      assert.equal(
        fresh.status,
        0,
        fresh.stderr,
      );

      assert.match(fresh.stdout, /PARENT_BODY/);

      const unavailable = "__unsupported__";

      const unknown = await client.callTool({
        name: unavailable,
        arguments: target,
      });

      assert.equal(unknown.isError, true);
      assert.match(JSON.stringify(unknown), /not found|unknown/i);
      const rejected = cli(target, unavailable);
      assert.notEqual(rejected.status, 0);
      assert.match(rejected.stderr + rejected.stdout, /Неизвестный tool/);

      const removed = {
        queries: [{ file: "a.js", symbol: "a", detail: "full" }],
      };

      assert.equal(
        (await client.callTool({ name: "context", arguments: removed }))
          .isError,
        true,
      );

      assert.match(cli(removed).stdout, /^invalid-input:.*detail/);
    }),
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
        "context",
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
          "context",
          args,
        ),
        /TRANSPORT_END/,
      );
    });
  },
);
