import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import ts from "typescript";
import { fileKey } from "../file-key.ts";
import type { FileSystem } from "../fs.ts";
import { API } from "../sync.ts";
import { createSharedFiles, openSharedFileSystem } from "../shared-files.ts";
import { fixture } from "./shared-files-fixture.ts";

it("keeps captured files, directories and aliases in the filesystem after deletion", (test) => {
  const root = fixture(test);

  const sourceDirectory = path.join(
    root,
    "src",
    "nested",
  );

  const aliasDirectory = path.join(root, "aliases");
  fs.mkdirSync(sourceDirectory, { recursive: true });
  fs.mkdirSync(aliasDirectory);
  const file = path.join(sourceDirectory, "source.ts");
  const alias = path.join(aliasDirectory, "alias.ts");
  fs.writeFileSync(file, "export const value = 1;");
  fs.symlinkSync(file, alias);
  const canonical = fs.realpathSync.native(file);
  const system = openSharedFileSystem(createSharedFiles([file, alias]));
  fs.rmSync(path.join(root, "src"), { recursive: true });
  fs.rmSync(aliasDirectory, { recursive: true });

  for (const captured of [file, alias, canonical]) {
    assert.equal(system.fileExists?.(captured), true);
    assert.equal(system.readFile?.(captured), "export const value = 1;");
    assert.equal(system.realpath?.(captured), fileKey(canonical));
  }

  for (const directory of [root, sourceDirectory, aliasDirectory]) {
    assert.equal(system.directoryExists?.(directory), true);
  }

  const outside = path.join(root, "outside");
  assert.equal(system.fileExists?.(outside), undefined);
  assert.equal(system.directoryExists?.(outside), undefined);
  assert.equal(system.readDirectory?.(outside), undefined);
  assert.equal(system.readFile?.(outside), undefined);
  assert.equal(system.realpath?.(outside), undefined);
});

it("matches TypeScript directory globs, depth and live uncaptured dependencies", (test) => {
  const root = fixture(test);

  const sources = [
    "root.ts",
    ".hidden.ts",
    ".hidden/nested.ts",
    "src/included.ts",
    "src/live-only.ts",
    "src/excluded.test.ts",
    "src/deep/nested.ts",
    "src/plain.js",
    "unrelated/inside.ts",
    "node_modules/pkg/dependency.ts",
  ];

  for (const file of sources) {
    const absolute = path.join(root, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, "export const value = 1;");
  }

  const snapshot = createSharedFiles(
    ["root.ts", "src/included.ts", "src/deep/nested.ts"].map((file) =>
      path.join(root, file),
    ),
  );

  const system = openSharedFileSystem(snapshot);

  const selections: Parameters<NonNullable<FileSystem["readDirectory"]>>[] = [
    [root, [".ts"], ["**/*.test.ts"], ["src/**/*.ts"]],
    [root, [".ts", ".js"], undefined, ["**/*"], 1],
    [root, [".ts"], undefined, ["src/**/*.ts"], 2],
    [root, [".ts"], undefined, [".hidden.ts", ".hidden/**/*.ts"]],
    [root, [".ts"], undefined, ["node_modules/**/*.ts"]],
  ];

  for (const selection of selections) {
    assert.deepEqual(
      system.readDirectory?.(...selection),
      ts.sys.readDirectory(...selection),
    );
  }

  const included = system.readDirectory?.(
    root,
    [".ts"],
    [],
    ["src/**/*.ts"],
  );

  assert.ok(included?.includes(path.join(root, "src/live-only.ts")));

  assert.equal(
    included?.includes(path.join(root, "unrelated/inside.ts")),
    false,
  );
});

it("keeps configured project membership and options after the captured root disappears", (test) => {
  const root = fixture(test);
  const file = path.join(root, "entry.ts");
  const config = path.join(root, "tsconfig.json");
  fs.writeFileSync(file, "export const value = 1;");

  const configuration = JSON.stringify({
    compilerOptions: { target: "ES5" },
    include: ["*.ts"],
  });

  fs.writeFileSync(
    config,
    Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(configuration, "utf16le"),
    ]),
  );

  const system = openSharedFileSystem(createSharedFiles([file, config]));
  fs.rmSync(root, { recursive: true });
  const api = new API({ cwd: root, fs: system });
  test.after(() => api.close());
  const snapshot = api.updateSnapshot({ openFiles: [file] });
  const project = snapshot.getDefaultProjectForFile(file);
  assert.equal(project?.configFileName, config);

  assert.equal(
    project?.program.getCompilerOptions().target,
    ts.ScriptTarget.ES5,
  );

  assert.equal(
    project?.program.getSourceFile(file)?.text,
    "export const value = 1;",
  );
});

it("preserves directory access errors instead of treating them as absent paths", (test) => {
  const root = fixture(test);
  const file = path.join(root, "entry.ts");
  fs.writeFileSync(file, "");
  const system = openSharedFileSystem(createSharedFiles([file]));

  const failure = Object.assign(new Error("directory denied"), {
    code: "EACCES",
  });

  test.mock.method(
    fs,
    "readdirSync",
    () => {
      throw failure;
    },
  );

  assert.throws(
    () => system.readDirectory?.(root),
    (error) => error === failure,
  );
});
