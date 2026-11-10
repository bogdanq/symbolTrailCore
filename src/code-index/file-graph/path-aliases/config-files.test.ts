import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { withFixture } from "../../../test/pipeline.ts";
import { resolutionConfigFiles } from "../path-aliases.ts";

it("watches inherited configuration dependencies and skips dependency directories", () => {
  withFixture(
    {
      "tsconfig.json": '{"extends":"./config/base.json"}',
      "config/base.json": '{"compilerOptions":{"allowJs":true}}',
      "nested/tsconfig.custom.json": "{broken",
      "node_modules/package/tsconfig.json": "{broken",
      ".hidden/tsconfig.json": "{broken",
      "entry.js": "export const value = 1;",
    },
    (root) => {
      const result = resolutionConfigFiles(root);

      for (const file of [
        "tsconfig.json",
        "config/base.json",
        "nested/tsconfig.custom.json",
        "package.json",
      ]) {
        assert.ok(result.includes(path.join(root, file)), file);
      }

      assert.equal(
        result.some((file) => file.includes("node_modules")),
        false,
      );

      assert.equal(
        result.some((file) => file.includes(".hidden")),
        false,
      );

      assert.deepEqual(result, [...new Set(result)].sort());
    },
  );
});

it("tolerates disappearing paths while watching configuration files", () => {
  withFixture({}, (root) => {
    fs.symlinkSync(
      path.join(root, "missing.json"),
      path.join(root, "tsconfig.old.json"),
    );

    assert.ok(
      resolutionConfigFiles(root).includes(path.join(root, "package.json")),
    );
  });
});

it("does not hide unexpected filesystem errors during configuration discovery", () => {
  withFixture({}, (root) => {
    assert.throws(
      () => resolutionConfigFiles(path.join(root, "x".repeat(1024))),
      { code: "ENAMETOOLONG" },
    );
  });
});
