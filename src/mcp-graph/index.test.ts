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

    for (const tool of [
      "callers",
      "callees",
      "find",
      "cycles",
      "dead",
      "review",
      "map",
    ]) {
      assert.equal(
        src.includes(`"${tool}"`),
        true,
        tool,
      );
    }

    for (const old of [
      '"graph"',
      '"search"',
      '"resolve"',
      '"get_definition"',
      '"get_references"',
      '"uses"',
      '"frame"',
      '"get_hover"',
      '"prepare_context"',
      '"import_cycles"',
      '"search_calls"',
    ]) {
      assert.equal(
        src.includes(`registerTool(\n  ${old}`),
        false,
        old,
      );

      assert.equal(
        src.includes(`registerTool(${old}`),
        false,
        old,
      );
    }

    assert.equal(src.includes("JSON.stringify"), false);
    assert.equal(src.includes("StdioServerTransport"), true);
    assert.equal(dispatch.includes("runCardTool"), true);
    assert.equal(dispatch.includes("format"), false);
    assert.equal(/"stack"/.test(src), false);
  });
});
