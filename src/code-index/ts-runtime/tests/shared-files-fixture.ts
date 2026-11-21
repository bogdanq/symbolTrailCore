import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";

export function fixture(test: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "shared-sources-"));
  test.after(() => fs.rmSync(root, { recursive: true, force: true }));

  return root;
}
