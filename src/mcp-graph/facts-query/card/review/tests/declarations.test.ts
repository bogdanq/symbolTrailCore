import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { reviewCard } from "../index.ts";
import { graphFromMaps } from "../../../../load.ts";
import { file } from "../../../fixtures.ts";
import { symbolsOf } from "./fixture.ts";

describe("card review declarations", () => {
  it("callers of foo(x: T) are headed by foo, not by the type", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-type-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    const cPath = path.join(tmp, "c.js");

    fs.writeFileSync(
      aPath,
      "export type T = {\n  n: number;\n};\nexport function foo(x: T) {\n  return x.n;\n}\n",
    );

    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');
    fs.writeFileSync(cPath, "export type Use = T;\n");

    execFileSync(
      "git",
      ["init"],
      { cwd: tmp, stdio: "ignore" },
    );

    execFileSync(
      "git",
      ["add", "."],
      { cwd: tmp, stdio: "ignore" },
    );

    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "init"],
      {
        cwd: tmp,
        stdio: "ignore",
      },
    );

    fs.writeFileSync(
      aPath,
      "export type T = {\n  n: string;\n};\nexport function foo(x: T) {\n  return x.n;\n}\n",
    );

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: {
            T: { file: "a.js", line: 1 },
            foo: { file: "a.js", line: 4 },
          },
        }),
        "b.js": file("b.js", {
          absPath: bPath,
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
        }),
        "c.js": file("c.js", { absPath: cPath }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "T",
              symbol: "a.js///T/type",
              line: 1,
              declKind: "type",
            },
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 4,
              declKind: "function",
              signature: "function foo(x: T)",
            },
            {
              role: "type",
              name: "T",
              symbol: "a.js/foo//T/type",
              line: 4,
              parent: "a.js///foo/function",
              origin: { file: "a.js", symbol: "a.js///T/type" },
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "b.js//x/foo/call",
              line: 2,
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
          ],
        },
        "c.js": {
          facts: [
            {
              role: "type",
              name: "T",
              symbol: "c.js///T/type",
              line: 1,
              origin: { file: "a.js", symbol: "a.js///T/type" },
            },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const text = reviewCard(g, { files: ["a.js"] });
      const blocks = text.split(/\n\n(?=\S|repo )/);

      const typeBlock = blocks.find((b) => b.startsWith("T a.js:"));

      const fooBlock = blocks.find((b) => b.startsWith("foo a.js:"));

      assert.ok(typeBlock?.includes("c.js:1:19 type T"), text);
      assert.ok(!typeBlock?.includes("call foo"), typeBlock!);
      assert.ok(fooBlock?.includes("b.js:2:1 call foo"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("changed export const is queried, including a read from a test file", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-export-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.test.js");
    fs.writeFileSync(aPath, "export const foo = 1;\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo;\n');

    execFileSync(
      "git",
      ["init"],
      { cwd: tmp, stdio: "ignore" },
    );

    execFileSync(
      "git",
      ["add", "."],
      { cwd: tmp, stdio: "ignore" },
    );

    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "init"],
      {
        cwd: tmp,
        stdio: "ignore",
      },
    );

    fs.writeFileSync(aPath, "export const foo = 2;\n");

    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: { foo: { file: "a.js", line: 1 } },
        }),
        "b.test.js": file("b.test.js", {
          absPath: bPath,
          tag: "test",
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
        }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/variable",
              line: 1,
              declKind: "variable",
            },
          ],
        },
        "b.test.js": {
          facts: [
            {
              role: "ref",
              name: "foo",
              symbol: "b.test.js//x/foo/ref",
              line: 2,
              origin: { file: "a.js", symbol: "a.js///foo/variable" },
            },
          ],
        },
      },
      { root: tmp },
    );

    try {
      const { text, symbols } = symbolsOf(() =>
        reviewCard(g, { files: ["a.js"] }),
      );

      assert.deepEqual(symbols, ["foo"]);
      assert.ok(text.includes("foo a.js:1"), text);
      assert.ok(text.includes("b.test.js:2:1 read foo"), text);

      assert.equal(
        text.split("\n").some((line) => line.startsWith("next ")),
        false,
        text,
      );
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
