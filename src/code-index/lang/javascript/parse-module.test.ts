/** Витрина из черновика одного прохода: `export { foo } from "./a"`. */
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { describe, it } from "node:test";
import { applyExportDraft } from "../../file-graph/fill-exports.ts";
import { parseModule } from "./parse-module.ts";
import type { Node } from "../../file-graph/types";

describe("parseModule export draft", () => {
  it("export { foo } from ./a.js resolves the showcase to the leaf decl", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "draft-"));
    const leaf = path.join(root, "a.js");
    const barrel = path.join(root, "b.js");
    fs.writeFileSync(leaf, "export function foo() {}\n");
    fs.writeFileSync(barrel, 'export { foo } from "./a.js";\n');

    try {
      const leafParse = parseModule(fs.readFileSync(leaf, "utf8"), "a.js");
      const barrelParse = parseModule(fs.readFileSync(barrel, "utf8"), "b.js");

      const fileMap: Record<string, Node> = {
        "a.js": { id: "a.js", absPath: leaf, out: [], in: [], exports: {} },
        "b.js": { id: "b.js", absPath: barrel, out: [], in: [], exports: {} },
      };

      const drafts = new Map([
        ["a.js", leafParse.draft],
        ["b.js", barrelParse.draft],
      ]);

      const resolve = (_dir: string, source: string) =>
        source.includes("a.js") ? "a.js" : null;

      applyExportDraft(
        fileMap,
        "b.js",
        resolve,
        drafts,
      );

      assert.deepEqual(fileMap["b.js"]?.exports.foo, {
        file: "a.js",
        line: 1,
        offset: 16,
      });

      assert.deepEqual(fileMap["a.js"]?.exports.foo, {
        file: "a.js",
        line: 1,
        offset: 16,
      });
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
