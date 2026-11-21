/** Сквозной вход слоя: extractImports(файл) → RawImport. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { extractImports } from "./extract-imports.ts";

function importsOf(name: string, code: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ts-imp-"));
  const file = path.join(dir, name);
  fs.writeFileSync(file, code);

  try {
    return extractImports(file);
  }

  finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("extractImports", () => {
  it("import() is a file import with star specifiers", () => {
    assert.deepEqual(
      importsOf("app.js", 'const m = await import("./leaf")\n'),
      [{ source: "./leaf", specifiers: ["*"], kind: "import", line: 1 }],
    );
  });

  it("side-effect import and export { foo } from stay file edges", () => {
    assert.deepEqual(importsOf("app.js", 'import "./leaf"\n'), [
      {
        source: "./leaf",
        specifiers: ["*"],
        kind: "import",
        line: 1,
        sideEffect: true,
        importRange: { line: 1, column: 1, endLine: 1, endColumn: 16 },
      },
    ]);

    assert.deepEqual(importsOf("barrel.js", 'export { foo } from "./leaf"\n'), [
      { source: "./leaf", specifiers: ["foo"], kind: "reexport", line: 1 },
    ]);
  });

  it("import type names stay specifiers (no intra vertex here)", () => {
    assert.deepEqual(
      importsOf("app.ts", 'import type { Foo } from "./leaf"\n'),
      [{ source: "./leaf", specifiers: ["Foo"], kind: "import", line: 1 }],
    );
  });

  it("RawImport.line is 1-based from the import statement", () => {
    assert.deepEqual(importsOf("app.js", '\nrequire("./leaf")\n'), [
      { source: "./leaf", specifiers: ["*"], kind: "import", line: 2 },
    ]);
  });
});
