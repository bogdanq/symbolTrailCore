import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";
import { type SharedSourcePlan } from "../../ts-runtime/shared-files.ts";

export function hash(source: string): string {
  return createHash("sha256").update(source).digest("hex");
}

export function fixture(test: TestContext) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "source-registry-"));

  test.after(() => {
    test.mock.restoreAll();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  return (name: string, source: string) => {
    const file = path.join(directory, name);
    fs.writeFileSync(file, source);

    return file;
  };
}

export function known(files: [string, string][]): SharedSourcePlan {
  return {
    files: files.map(([file]) => file),
    versions: files.map(([file, source]) => [file, hash(source)]),
  };
}
