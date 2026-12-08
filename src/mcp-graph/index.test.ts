import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as path from "path";

describe("mcp-graph leftover", () => {
  it("has no walkCone, ConePath, or cone.ts", () => {
    const dir = path.join(process.cwd(), "src/mcp-graph");
    assert.equal(fs.existsSync(path.join(dir, "cone.ts")), false);
    const files: string[] = [];

    const walk = (d: string) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);

        if (f.isDirectory()) walk(p);

        else if (f.name.endsWith(".ts") && !f.name.endsWith(".test.ts"))
          files.push(p);
      }
    };

    walk(dir);

    for (const p of files) {
      const src = fs.readFileSync(p, "utf-8");

      assert.equal(
        src.includes("walkCone"),
        false,
        p,
      );

      assert.equal(
        src.includes("ConePath"),
        false,
        p,
      );

      assert.equal(
        src.includes("transitiveImportFiles"),
        false,
        p,
      );
    }
  });

  it("registers text cards, not JSON envelopes", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/mcp-graph/index.ts"),
      "utf-8",
    );

    const dispatch = fs.readFileSync(
      path.join(process.cwd(), "src/mcp-graph/dispatch.ts"),
      "utf-8",
    );

    const names = [...src.matchAll(/registerTool\(\s*"([^"]+)"/g)].map(
      ([, name]) => name,
    );

    assert.deepEqual(names, [
      "context",
      "find",
      "cycles",
      "dead",
      "review",
      "map",
    ]);

    assert.equal(src.includes("JSON.stringify"), false);
    assert.equal(src.includes("StdioServerTransport"), true);
    assert.equal(dispatch.includes("runCardTool"), true);
    assert.equal(dispatch.includes("format"), false);
    assert.equal(/"stack"/.test(src), false);
  });
});
