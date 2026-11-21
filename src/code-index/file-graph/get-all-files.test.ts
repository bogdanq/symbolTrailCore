import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "fs";
import os from "os";
import path from "path";
import { buildFileGraph } from "./build.ts";
import { createJavascriptPack } from "../lang/index.ts";
import { getAllFiles, getAllFilesAsync } from "./get-all-files.ts";
import { keepIndexPath } from "./index-path.ts";

const INDEX_EXT = [
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
];

describe("keepIndexPath", () => {
  it("keeps source files, declarations and dotfiles, drops build output", () => {
    assert.equal(keepIndexPath("src/a.ts", INDEX_EXT), true);
    assert.equal(keepIndexPath("src/a.tsx", INDEX_EXT), true);
    assert.equal(keepIndexPath(".eslintrc.js", INDEX_EXT), true);
    assert.equal(keepIndexPath("src/a.d.ts", INDEX_EXT), true);
    assert.equal(keepIndexPath("dist/a.js", INDEX_EXT), false);
    assert.equal(keepIndexPath("src/node_modules/a.js", INDEX_EXT), false);
    assert.equal(keepIndexPath("src/.hidden/a.js", INDEX_EXT), false);
    assert.equal(keepIndexPath("src/examples/a.js", INDEX_EXT), true);
    assert.equal(keepIndexPath("src/ui/a.ts", INDEX_EXT), true);
  });
});

describe("getAllFiles / buildFileGraph walk", () => {
  it("buildFileGraph sees a.ts → b.ts and x.test.ts with tag test", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "files-walk-"));

    try {
      fs.writeFileSync(
        path.join(root, "a.ts"),
        'import { foo } from "./b.ts";\n',
      );

      fs.writeFileSync(path.join(root, "b.ts"), "export function foo() {}\n");

      fs.writeFileSync(
        path.join(root, "x.test.ts"),
        "export function hidden() {}\n",
      );

      const { fileMap, allFilePaths } = buildFileGraph(
        root,
        createJavascriptPack(root),
      );

      assert.ok(fileMap["a.ts"]);
      assert.ok(fileMap["b.ts"]);
      assert.equal(fileMap["a.ts"].tag, undefined);
      assert.equal(fileMap["x.test.ts"]?.tag, "test");

      assert.equal(
        allFilePaths.some((p) => path.basename(p) === "x.test.ts"),
        true,
      );

      assert.deepEqual(fileMap["a.ts"].out, [
        { to: "b.ts", specifiers: ["foo"], kind: "import", line: 1 },
      ]);
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  for (const directory of ["examples", "ui"]) {
    it(`indexes imports into nested ${directory} and a separately selected root`, () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "files-nested-"));

      const nested = path.join(
        root,
        "src",
        directory,
      );

      try {
        fs.mkdirSync(nested, { recursive: true });

        fs.writeFileSync(
          path.join(root, "a.ts"),
          `import { foo } from "./src/${directory}/b.ts";\n`,
        );

        fs.writeFileSync(
          path.join(nested, "b.ts"),
          "export function foo() {}\n",
        );

        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        assert.ok(fileMap[`src/${directory}/b.ts`]);

        assert.deepEqual(fileMap["a.ts"]?.out, [
          {
            to: `src/${directory}/b.ts`,
            specifiers: ["foo"],
            kind: "import",
            line: 1,
          },
        ]);

        assert.deepEqual(getAllFiles(nested, [".ts"]), [
          path.join(nested, "b.ts"),
        ]);
      }

      finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }

  it("uses the same Git selection on a full walk and after a directory rename", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "files-git-selection-"));

    try {
      execFileSync(
        "git",
        ["init", "-q"],
        { cwd: root },
      );

      fs.writeFileSync(path.join(root, ".gitignore"), "ignored/\n");
      fs.mkdirSync(path.join(root, "ignored"));
      fs.mkdirSync(path.join(root, "ui"));

      fs.writeFileSync(
        path.join(root, "ignored/a.ts"),
        "export const ignored = 1;\n",
      );

      fs.writeFileSync(
        path.join(root, "ui/b.ts"),
        "export function foo() {}\n",
      );

      fs.writeFileSync(
        path.join(root, "ui/flags.d.ts"),
        "export declare const enabled: boolean;\n",
      );

      fs.writeFileSync(
        path.join(root, "a.ts"),
        'import { foo } from "./ui/b.ts";\n',
      );

      execFileSync(
        "git",
        ["add", "a.ts", "ui/b.ts", "ui/flags.d.ts"],
        { cwd: root },
      );

      const initial = buildFileGraph(root, createJavascriptPack(root));

      assert.deepEqual(Object.keys(initial.fileMap).sort(), [
        "a.ts",
        "ui/b.ts",
        "ui/flags.d.ts",
      ]);

      assert.deepEqual(
        (await getAllFilesAsync(root, INDEX_EXT)).sort(),
        initial.allFilePaths.slice().sort(),
      );

      fs.renameSync(path.join(root, "ui"), path.join(root, "uiz"));

      fs.writeFileSync(
        path.join(root, "a.ts"),
        'import { foo } from "./uiz/b.ts";\n',
      );

      const renamed = buildFileGraph(root, createJavascriptPack(root));

      assert.deepEqual(Object.keys(renamed.fileMap).sort(), [
        "a.ts",
        "uiz/b.ts",
        "uiz/flags.d.ts",
      ]);

      assert.equal(renamed.fileMap["a.ts"]?.out[0]?.to, "uiz/b.ts");

      assert.deepEqual(
        (await getAllFilesAsync(root, INDEX_EXT)).sort(),
        renamed.allFilePaths.slice().sort(),
      );
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("skips dist/build/coverage, *.generated.* and node_modules; keeps declarations and tests", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "files-gen-"));

    try {
      fs.mkdirSync(path.join(root, "dist"));
      fs.mkdirSync(path.join(root, "build"));
      fs.mkdirSync(path.join(root, "coverage"));
      fs.mkdirSync(path.join(root, "node_modules"));
      fs.mkdirSync(path.join(root, "__tests__"));
      fs.writeFileSync(path.join(root, "a.ts"), "export function foo() {}\n");

      fs.writeFileSync(
        path.join(
          root,
          "dist",
          "x.ts",
        ),
        "export function hidden() {}\n",
      );

      fs.writeFileSync(
        path.join(
          root,
          "build",
          "y.ts",
        ),
        "export function hidden() {}\n",
      );

      fs.writeFileSync(
        path.join(
          root,
          "coverage",
          "z.ts",
        ),
        "export function hidden() {}\n",
      );

      fs.writeFileSync(
        path.join(root, "foo.generated.ts"),
        "export const g = 1;\n",
      );

      fs.writeFileSync(
        path.join(root, "foo.d.ts"),
        "export declare const t: boolean;\n",
      );

      fs.writeFileSync(
        path.join(root, "x.test.ts"),
        "export function hidden() {}\n",
      );

      fs.writeFileSync(
        path.join(
          root,
          "__tests__",
          "x.ts",
        ),
        "export function hidden() {}\n",
      );

      fs.writeFileSync(
        path.join(
          root,
          "node_modules",
          "pkg.ts",
        ),
        "export const n = 1;\n",
      );

      fs.symlinkSync(path.join(root, "a.ts"), path.join(root, "linked.ts"));

      fs.symlinkSync(
        path.join(root, "__tests__"),
        path.join(root, "linked"),
        "dir",
      );

      const { fileMap, allFilePaths } = buildFileGraph(
        root,
        createJavascriptPack(root),
      );

      const names = new Set(allFilePaths.map((p) => path.basename(p)));

      assert.ok(fileMap["a.ts"]);
      assert.equal(fileMap["dist/x.ts"], undefined);
      assert.equal(fileMap["build/y.ts"], undefined);
      assert.equal(fileMap["coverage/z.ts"], undefined);
      assert.equal(fileMap["foo.generated.ts"], undefined);
      assert.ok(fileMap["foo.d.ts"]);
      assert.equal(fileMap["x.test.ts"]?.tag, "test");
      assert.equal(fileMap["__tests__/x.ts"]?.tag, "test");
      assert.equal(fileMap["node_modules/pkg.ts"], undefined);
      assert.ok(fileMap["linked.ts"]);
      assert.ok(fileMap["linked/x.ts"]);
      assert.equal(names.has("a.ts"), true);
      assert.equal(names.has("x.test.ts"), true);
      assert.equal(names.has("x.ts"), true);
      assert.equal(names.has("foo.d.ts"), true);
      assert.equal(names.has("pkg.ts"), false);

      assert.deepEqual(
        (await getAllFilesAsync(root, INDEX_EXT)).sort(),
        allFilePaths.slice().sort(),
      );
    }

    finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
