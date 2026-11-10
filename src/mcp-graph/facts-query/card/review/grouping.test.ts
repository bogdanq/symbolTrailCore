import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { it } from "node:test";
import { extractFacts } from "../../../../code-index/lang/index.ts";
import { collectDelivery as runCardTool } from "../../../context-delivery-fixture.ts";
import { project, withFiles } from "../fixture.ts";
import { commit } from "./tests/fixture.ts";

it("review packs no-snippet coordinates with every indexed call range and bounded lines", async () => {
  const sources = {
    "a.js": "export function foo() {\n  return 1;\n}\n",
    "outside.js": `function outside() {\n${"  foo(); foo();\n".repeat(18)}}\n`,
  };

  await withFiles(sources, async (root, abs) => {
    commit(root);

    const facts = extractFacts(sources["outside.js"], "outside.js").facts;

    const calls = facts.filter((fact) => fact.role === "call");

    for (const call of calls)
      call.origin = { file: "a.js", symbol: "a.js///foo/function" };

    const graph = project(
      {
        "a.js": {
          absPath: abs["a.js"],
          facts: extractFacts(sources["a.js"], "a.js").facts,
        },
        "outside.js": { absPath: abs["outside.js"], facts },
      },
      root,
    );

    fs.writeFileSync(abs["a.js"]!, sources["a.js"].replace("1;", "2;"));

    const raw = execFileSync(
      "git",
      ["diff", "HEAD", "--", "a.js"],
      { cwd: root, encoding: "utf8" },
    ).trimEnd();

    const read = () =>
      runCardTool(
        graph,
        "review",
        { queries: [{ files: ["a.js"] }] },
      );

    for (const available of [true, false]) {
      if (!available) fs.unlinkSync(abs["outside.js"]!);

      const text = await read();

      const rows = text
        .split("\n")
        .filter((line) => /^\s+.*@\d+-\d+/.test(line));

      assert.ok(text.includes(raw));
      assert.ok(rows.length < calls.length, text);

      assert.ok(
        rows.some((line) => (line.match(/@\d+-\d+/g) ?? []).length > 1),
      );

      assert.ok(rows.every((line) => line.length <= 120));

      for (const call of calls) {
        const range = `@${call.call_start}-${call.call_end}`;

        assert.equal(
          text.split(range).length - 1,
          1,
          range,
        );
      }

      assert.doesNotMatch(text, /^source-omitted |^page /m);

      if (available) {
        assert.equal(
          (text.match(/^source outside\.js:1-20$/gm) ?? []).length,
          1,
        );
      }

      else {
        assert.doesNotMatch(text, /^source /m);
      }
    }
  });
});

it("review keeps distinct indexed parents when their visible labels are equal", async () => {
  const sources = {
    "a.js": "export function foo() {\n  return 1;\n}\n",
    "outside.js": "foo(); foo;\nfoo(); foo;\n",
  };

  await withFiles(sources, async (root, abs) => {
    commit(root);
    const facts = extractFacts(sources["outside.js"], "outside.js").facts;

    for (const fact of facts) {
      if (fact.name !== "foo") continue;

      fact.origin = { file: "a.js", symbol: "a.js///foo/function" };
      fact.parent = `outside.js/${fact.line}/shared/function`;
    }

    const graph = project(
      {
        "a.js": {
          absPath: abs["a.js"],
          facts: extractFacts(sources["a.js"], "a.js").facts,
        },
        "outside.js": { absPath: abs["outside.js"], facts },
      },
      root,
    );

    fs.writeFileSync(abs["a.js"]!, sources["a.js"].replace("1;", "2;"));
    fs.unlinkSync(abs["outside.js"]!);

    const text = await runCardTool(
      graph,
      "review",
      { queries: [{ files: ["a.js"] }] },
    );

    assert.equal(
      (text.match(/^    shared$/gm) ?? []).length,
      2,
      text,
    );

    assert.equal(
      (text.match(/\bcall\b/g) ?? []).length,
      2,
      text,
    );

    assert.equal(
      (text.match(/^\s+\d+ read\b/gm) ?? []).length,
      2,
      text,
    );
  });
});
