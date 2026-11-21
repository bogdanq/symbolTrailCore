/** Снимок TS не соединяет новый текст с уже разобранными фактами. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildFactsMapsInParallel } from "./resolve.ts";

function fixture(test: TestContext) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "shared-ts-version-"),
  );

  const previous = process.env.FILEGRAPH_JOBS;
  process.env.FILEGRAPH_JOBS = "3";

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previous;

    fs.rmSync(directory, { recursive: true, force: true });
  });

  const roots = ["a", "b", "c"].map((name) => {
    const root = path.join(directory, name);
    fs.mkdirSync(root);

    fs.writeFileSync(
      path.join(root, "index.ts"),
      "export function make() { return { exact() {} }; }\nmake().exact();",
    );

    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      '{"compilerOptions":{"target":"ESNext"},"include":["*.ts"]}',
    );

    return { name, path: root };
  });

  return {
    roots,
    snapshots: buildRepoIndex(roots, createJavascriptPack).snapshots,
  };
}

it("rejects same-length source changes between parsing and shared TS capture", async (test) => {
  const { roots, snapshots } = fixture(test);
  const file = path.join(roots[0]!.path, "index.ts");

  fs.writeFileSync(
    file,
    fs.readFileSync(file, "utf8").replace(/exact/g, "other"),
  );

  await assert.rejects(
    buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 3, executor: "threads" },
    ),
    /Source changed before the TS snapshot/,
  );
});

it("rejects changed configuration before starting shared TS analysis", async (test) => {
  const { roots, snapshots } = fixture(test);

  fs.writeFileSync(
    path.join(roots[0]!.path, "tsconfig.json"),
    '{"compilerOptions":{"target":"ES2020"},"include":["*.ts"]}',
  );

  await assert.rejects(
    buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 3, executor: "threads" },
    ),
    /Source changed before the TS snapshot/,
  );
});
