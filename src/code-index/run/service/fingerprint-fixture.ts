import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";
import type { IndexRequest } from "./types.ts";

export function fixture(test: TestContext): IndexRequest {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "index-fingerprint-"),
  );

  test.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  for (const name of ["a", "b"]) {
    fs.mkdirSync(path.join(directory, name));

    fs.writeFileSync(
      path.join(
        directory,
        name,
        "index.ts",
      ),
      "export const value = 1;\n",
    );
  }

  fs.writeFileSync(
    path.join(directory, "runtime.mjs"),
    "export const runtime = 1;\n",
  );

  return {
    cwd: directory,
    world: "app",
    roots: [
      { name: "a", path: "a" },
      { name: "b", path: "b" },
    ],
    options: {},
    environment: {},
    runtime: "runtime.mjs",
  };
}
