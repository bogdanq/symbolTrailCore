import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { reviewCard } from "../index.ts";
import { graphFromMaps, indexFromMaps } from "../../../../load.ts";
import { file } from "../../../fixtures.ts";

describe("card review root", () => {
  function tempRepo(): { tmp: string; aPath: string; bPath: string } {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-root-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');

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

    fs.writeFileSync(aPath, "export function foo(a) {\n  return a ?? 1;\n}\n");

    return { tmp, aPath, bPath };
  }

  function reviewGraph(
    aPath: string,
    bPath: string,
    root: string,
    repo?: string,
  ) {
    return graphFromMaps(
      {
        "a.js": file("a.js", {
          absPath: aPath,
          exports: { foo: { file: "a.js", line: 1 } },
          in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 1 }],
        }),
        "b.js": file("b.js", {
          absPath: bPath,
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
        }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "a.js///foo/function",
              line: 1,
              declKind: "function",
              signature: "function foo(a)",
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
      },
      { root },
      repo ? { repo } : undefined,
    );
  }

  it("falls back to git toplevel when meta.root points into .SymbolTrail", () => {
    const { tmp, aPath, bPath } = tempRepo();
    const dotSymbolTrail = path.join(tmp, ".SymbolTrail");
    fs.mkdirSync(dotSymbolTrail);

    try {
      const text = reviewCard(
        reviewGraph(
          aPath,
          bPath,
          dotSymbolTrail,
        ),
        {
          files: ["a.js"],
        },
      );

      assert.ok(text.includes("diff --git a/a.js b/a.js"), text);
      assert.ok(text.includes("foo  a.js:1"), text);
      assert.ok(text.includes("b.js:2:1 call foo"), text);
      assert.ok(!text.includes("import foo"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("takes root from meta.roots by repo", () => {
    const { tmp, aPath, bPath } = tempRepo();

    try {
      const g = reviewGraph(
        aPath,
        bPath,
        path.join(tmp, ".SymbolTrail"),
        "r",
      );

      const index = indexFromMaps([g], {
        root: path.join(tmp, ".SymbolTrail"),
        roots: [{ name: "r", path: tmp }],
      });

      const text = reviewCard(index, { files: ["a.js"], repo: "r" });
      assert.ok(text.includes("diff --git a/a.js b/a.js"), text);
      assert.ok(text.includes("foo  a.js:1"), text);
      assert.ok(text.includes("b.js:2:1 call foo"), text);
      assert.ok(!text.includes("import foo"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
