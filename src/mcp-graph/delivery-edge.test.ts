import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { it } from "node:test";
import { extractFacts } from "../code-index/lang/index.ts";
import { parseMcpCall } from "./cli/parse-call.ts";
import { collectDelivery } from "./context-delivery-fixture.ts";
import { runCardTool } from "./dispatch.ts";
import { indexFromMaps } from "./load.ts";
import { decl, fact, project, withFiles } from "./facts-query/card/fixture.ts";
import { setCardLimits } from "./facts-query/card/shared/limits.ts";
import type { QuerySource } from "./types.ts";

type Request = { tool: string; args: Record<string, unknown> };

function delivery(text: string) {
  const heading = text.match(
    /^delivery · total (\d+) · start (\d+) · shown (\d+) · remaining (\d+)[^\n]*\n/,
  );

  assert.ok(heading, text.slice(0, 500));

  const start = Number(heading[2]);
  const shown = Number(heading[3]);
  const remaining = Number(heading[4]);
  const content = text.slice(heading[0].length, heading[0].length + shown);
  const tail = text.slice(heading[0].length + shown).trim();

  assert.ok(shown > 0);
  assert.equal(start + shown + remaining, Number(heading[1]));

  return { start, shown, remaining, content, tail };
}

function next(text: string): Request {
  assert.ok(text.startsWith("page "), text);

  const parsed = parseMcpCall(text.slice(5));

  assert.ok(!("error" in parsed), text);

  return parsed;
}

async function chain(graph: QuerySource, request: Request) {
  const parts: string[] = [];
  let offset = 0;
  let current = request;

  for (;;) {
    const text = await runCardTool(
      graph,
      current.tool,
      current.args,
    );

    assert.ok(text.length <= 16_000, String(text.length));

    const part = delivery(text);

    assert.equal(part.start, offset);

    assert.equal(
      Buffer.from(part.content, "utf8").toString("utf8"),
      part.content,
    );

    parts.push(part.content);
    offset += part.shown;

    assert.ok(parts.length < 100);

    if (!part.remaining) {
      assert.equal(part.tail, "");

      return parts;
    }

    current = next(part.tail);
  }
}

it("preserves page-looking and directive-looking raw diff lines in their original order", () => {
  const original = [
    "const payload = `",
    'page dead({ queries: [{ more: "all" }] })',
    "more literal-data",
    'next dead({ queries: [{ more: "all" }] })',
    "UNCHANGED",
    "END`;",
    `const large = '${"x".repeat(24_000)}';`,
    "const value = 1;",
  ].join("\n");

  return withFiles({ "a.js": original }, async (root, abs) => {
    const graph = project(
      {
        "a.js": {
          absPath: abs["a.js"],
          facts: extractFacts(original, "a.js").facts,
        },
      },
      root,
    );

    for (const args of [
      ["init"],
      ["add", "."],
      ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "fixture"],
    ]) {
      execFileSync(
        "git",
        args,
        { cwd: root, stdio: "ignore" },
      );
    }

    writeFileSync(abs["a.js"], original.replace("UNCHANGED", "CHANGED"));

    const expected = execFileSync(
      "git",
      ["diff", "HEAD", "--", "a.js"],
      { cwd: root, encoding: "utf8" },
    ).replace(/\n$/, "");

    const args = { queries: [{ files: ["a.js"] }] };

    const initial = await runCardTool(
      graph,
      "review",
      args,
    );

    assert.match(initial, /^delivery .*partial/m);

    const actual = await collectDelivery(
      graph,
      "review",
      args,
    );

    assert.equal(actual, expected);
    assert.match(actual, /^ page dead\(/m);
    assert.match(actual, /^ more literal-data$/m);
    assert.match(actual, /^ next dead\(/m);
  });
});

it("splits a long Unicode source line without losing or breaking a code point", () => {
  const payload = "🙂Ж\u0301".repeat(10_000);
  const source = `function candidate() {\n  return '${payload}END';\n}`;

  return withFiles({ "a.js": source }, async (root, abs) => {
    const graph = project(
      {
        "a.js": {
          absPath: abs["a.js"],
          facts: extractFacts(source, "a.js").facts,
        },
      },
      root,
    );

    const parts = await chain(graph, {
      tool: "callees",
      args: { queries: [{ file: "a.js", symbol: "candidate" }] },
    });

    assert.ok(parts.length >= 3);

    const combined = parts.join("");

    assert.equal(combined.split(payload).length, 2);
    assert.match(combined, /END';$/m);
    assert.doesNotMatch(combined, /truncated|context limited/);
  });
});

it("replays a batch delivery tail alone or in a different batch without changing its remaining content", () => {
  const source = `function candidate() {\n  return '${"tail-payload-".repeat(2000)}END';\n}`;

  return withFiles({ "a.js": source, "empty.js": "" }, async (root, abs) => {
    const graph = project(
      {
        "a.js": {
          absPath: abs["a.js"],
          facts: extractFacts(source, "a.js").facts,
        },
        "empty.js": { absPath: abs["empty.js"], facts: [] },
      },
      root,
    );

    const query = { file: "a.js", symbol: "candidate" };

    const batch = await runCardTool(
      graph,
      "callees",
      {
        queries: Array.from({ length: 8 }, () => query),
      },
    );

    assert.ok(batch.length <= 16_000);

    const first = batch
      .split(/^\[2\]\n/m)[0]!
      .replace(/^\[1\]\n/, "")
      .trimEnd();

    const part = delivery(first);
    const request = next(part.tail);

    const suffix = await collectDelivery(
      graph,
      request.tool,
      request.args,
    );

    const expected = await collectDelivery(
      graph,
      "callees",
      { queries: [query] },
    );

    assert.equal(part.content + suffix, expected);

    const replay = await runCardTool(
      graph,
      request.tool,
      request.args,
    );

    assert.equal(
      await runCardTool(
        graph,
        request.tool,
        request.args,
      ),
      replay,
    );

    const resumedQuery = (
      request.args.queries as Record<string, unknown>[]
    )[0]!;

    const resumedBatch = await collectDelivery(
      graph,
      "callees",
      {
        queries: [resumedQuery, { file: "empty.js", symbol: "candidate" }],
      },
    );

    assert.equal(
      resumedBatch
        .split(/^\[2\]\n/m)[0]!
        .replace(/^\[1\]\n/, "")
        .trimEnd(),
      suffix,
    );
  });
});

it("rejects malformed and nested delivery cursors and restarts a tail used for another selection", () => {
  const source = `function candidate() {\n  return '${"x".repeat(16_000)}';\n}`;

  return withFiles({ "a.js": source, "other.js": "" }, async (root, abs) => {
    const graph = project(
      {
        "a.js": {
          absPath: abs["a.js"],
          facts: extractFacts(source, "a.js").facts,
        },
        "other.js": { absPath: abs["other.js"], facts: [] },
      },
      root,
    );

    const first = await runCardTool(
      graph,
      "callees",
      { queries: [{ file: "a.js", symbol: "candidate" }] },
    );

    const request = next(delivery(first).tail);
    const query = (request.args.queries as Record<string, unknown>[])[0]!;
    const token = String(query.more);
    const fields = token.slice("page:3.".length).split(".");

    const replace = (index: number, value: string) => {
      const changed = [...fields];

      changed[index] = value;

      return "page:3." + changed.join(".");
    };

    for (const more of [
      "page:3.broken",
      token + ".extra",
      replace(0, fields[0] + "="),
      replace(1, "0"),
      replace(1, "0" + fields[1]),
      replace(2, "_w"),
      replace(2, Buffer.from(token).toString("base64url")),
    ]) {
      const result = await runCardTool(
        graph,
        "callees",
        {
          queries: [{ ...query, more }],
        },
      );

      assert.match(
        result,
        /^invalid-input: queries\[0\]\.more:/,
        more,
      );
    }

    const changed = await runCardTool(
      graph,
      "callees",
      {
        queries: [{ ...query, file: "other.js" }],
      },
    );

    assert.match(changed, /^view-changed:.*\nrestart callees/);
    assert.doesNotMatch(changed, /page:3\./);
  });
});

it("delivers several address footers across a consistently small batch budget without stalling", async () => {
  const prefix = "src/" + "long-area-".repeat(16);
  const file = `${prefix}/a.js`;

  const graphs = ["A", "B", "C", "D", "E"].map((repo) => {
    const target = decl(
      file,
      "target",
      1,
    );

    const origin = { file, symbol: target.symbol };

    return {
      ...project({
        [file]: {
          facts: [target],
          exports: ["target"],
          in: [{ from: "other.js", kind: "import", specifiers: ["target"] }],
        },
        [`${prefix}/use.js`]: [
          fact(
            `${prefix}/use.js`,
            "call",
            "target",
            1,
            { origin },
          ),
        ],
        "other.js": {
          facts: [
            fact(
              "other.js",
              "call",
              "target",
              1,
              { origin },
            ),
          ],
          out: [{ to: file, kind: "import", specifiers: ["target"] }],
        },
      }),
      repo,
      gitMap: {
        commits: { aaa: { author: "t", at: "2026-01-01", message: "fixture" } },
        blame: { [file]: [{ start: 1, end: 1, sha: "aaa" }] },
        decl_lines: {},
        sha_points: {},
      },
    };
  });

  const graph = indexFromMaps(graphs, {
    root: "/fixture",
    version: "footer-delivery",
  });

  setCardLimits(graph, {
    MAP_DOORS: 2,
    MAP_NEIGHBORS: 2,
    MAP_INSIDE: 2,
    MAP_HOTSPOT: 2,
  });

  let query: Record<string, unknown> = { prefix };
  let offset = 0;
  let received = "";
  let replies = 0;
  const fragments: string[] = [];

  for (;;) {
    const batch = await runCardTool(
      graph,
      "map",
      {
        queries: Array.from({ length: 8 }, () => query),
      },
    );

    assert.ok(batch.length <= 16_000, String(batch.length));
    assert.doesNotMatch(batch, /response-too-large|view-changed/);

    const first = batch
      .split(/^\[2\]\n/m)[0]!
      .replace(/^\[1\]\n/, "")
      .trimEnd();

    const part = delivery(first);

    assert.equal(part.start, offset);
    received += part.content;
    fragments.push(part.content);
    offset += part.shown;
    replies++;

    assert.ok(replies < 20);

    for (const line of part.content.split("\n")) {
      if (!line.trimStart().startsWith("page map(")) continue;

      const parsed = parseMcpCall(line.trim().slice(5));

      assert.ok(!("error" in parsed), line);
    }

    if (!part.remaining) {
      assert.equal(part.tail, "");

      break;
    }

    const request = next(part.tail);

    query = (request.args.queries as Record<string, unknown>[])[0]!;
  }

  const expected = await collectDelivery(
    graph,
    "map",
    {
      queries: [{ prefix }],
    },
  );

  assert.equal(received, expected);

  const footers = received
    .split("\n")
    .filter((line) => line.startsWith("page map("));

  assert.equal(footers.length, 4);
  assert.equal(new Set(footers).size, 4);
  assert.ok(replies > 2);

  for (const footer of footers)
    assert.ok(
      fragments.some((fragment) => fragment.includes(footer)),
      footer,
    );
});
