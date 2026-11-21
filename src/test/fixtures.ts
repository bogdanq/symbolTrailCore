/** Временная файловая фикстура, которая живёт до завершения теста. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";

export function createFixture(
  test: TestContext,
  files: Record<string, string>,
): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "graph-fixture-"));

  test.after(() => fs.rmSync(root, { recursive: true, force: true }));

  for (const [file, source] of Object.entries(files)) {
    const destination = path.join(root, file);

    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, source);
  }

  return root;
}
