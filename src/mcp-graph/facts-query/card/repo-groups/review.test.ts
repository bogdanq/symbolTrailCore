import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { decl, fact, project, withFiles } from "../fixture.ts";
import { repoHeaders } from "./fixture.ts";

it("review: shares repository headings across changed declarations and files", () =>
  withFiles(
    {
      "a.js": "export function foo() { return 1; }\n",
      "c.js": "export function bar() { return 1; }\n",
      "b.js": "foo();\nfoo();\nbar();\nbar();\n",
    },
    async (root, abs) => {
      execFileSync(
        "git",
        ["init"],
        { cwd: root, stdio: "ignore" },
      );

      execFileSync(
        "git",
        ["add", "."],
        { cwd: root, stdio: "ignore" },
      );

      execFileSync(
        "git",
        [
          "-c",
          "user.name=t",
          "-c",
          "user.email=t@t",
          "commit",
          "-m",
          "fixture",
        ],
        { cwd: root, stdio: "ignore" },
      );

      for (const id of ["a.js", "c.js"]) {
        fs.writeFileSync(
          abs[id]!,
          fs.readFileSync(abs[id]!, "utf8").replace("1;", "2;"),
        );
      }

      const foo = decl(
        "a.js",
        "foo",
        1,
      );

      const bar = decl(
        "c.js",
        "bar",
        1,
      );

      const graph = {
        ...project(
          {
            "a.js": { absPath: abs["a.js"], facts: [foo], exports: ["foo"] },
            "c.js": { absPath: abs["c.js"], facts: [bar], exports: ["bar"] },
            "b.js": {
              absPath: abs["b.js"],
              facts: [foo, foo, bar, bar].map((target, index) =>
                fact(
                  "b.js",
                  "call",
                  target.name,
                  index + 1,
                  {
                    origin: {
                      file: index < 2 ? "a.js" : "c.js",
                      symbol: target.symbol,
                    },
                  },
                ),
              ),
            },
          },
          root,
        ),
        repo: "one",
      };

      const text = await runCardTool(
        graph,
        "review",
        {
          queries: [{ files: ["a.js", "c.js"] }],
        },
      );

      assert.equal(
        repoHeaders(text, "one"),
        1,
        text,
      );

      assert.match(text, /foo\s+a\.js:1/);
      assert.match(text, /bar\s+c\.js:1/);
      assert.match(text, /diff --git a\/a.js b\/a.js/);
      assert.match(text, /diff --git a\/c.js b\/c.js/);
      assert.match(text, /^ +1:1 2:1 call foo$/m);
      assert.match(text, /^ +3:1 4:1 call bar$/m);
    },
  ));
