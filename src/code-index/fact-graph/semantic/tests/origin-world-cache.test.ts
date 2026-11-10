import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { withFixture, withRepoFixtures } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import type { RootSnapshot } from "../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMaps } from "../../builder/build.ts";
import { createTscWorld } from "../world.ts";

type FileSystemReads = {
  stats: Map<string, number>;
  normalizations: Map<string, number>;
};

function observeFileSystem<T>(
  test: TestContext,
  run: (reads: FileSystemReads) => T,
  beforeStat?: (file: fs.PathLike) => void,
): T {
  const stat = fs.statSync;
  const normalize = path.normalize;

  const reads: FileSystemReads = {
    stats: new Map(),
    normalizations: new Map(),
  };

  const statMock = test.mock.method(
    fs,
    "statSync",
    ((file: fs.PathLike, options?: fs.StatSyncOptions) => {
      if (typeof file === "string") {
        reads.stats.set(file, (reads.stats.get(file) ?? 0) + 1);
      }

      beforeStat?.(file);

      return stat(file, options);
    }) as typeof fs.statSync,
  );

  const normalizeMock = test.mock.method(
    path,
    "normalize",
    (file: string) => {
      reads.normalizations.set(file, (reads.normalizations.get(file) ?? 0) + 1);

      return normalize(file);
    },
  );

  syncBuiltinESMExports();

  try {
    return run(reads);
  }

  finally {
    statMock.mock.restore();
    normalizeMock.mock.restore();
    syncBuiltinESMExports();
  }
}

function snapshotOf(root: string, name = "library"): RootSnapshot {
  return {
    name,
    path: root,
    fileMap: buildFileGraph(root, createJavascriptPack(root)).fileMap,
  };
}

function worldOf(root: string) {
  return createTscWorld([snapshotOf(root)], { library: {} });
}

for (const extension of ["js", "ts"]) {
  it(`reuses missing-path checks across TSC projects and preserves cross-repo origins (${extension})`, (test) => {
    const missing = "symbol-trail-cache-missing-fixture";

    const consumer = `import "${missing}";
import { create } from "library";
export const result = create().run();`;

    withRepoFixtures(
      {
        library: {
          [`index.${extension}`]: `export function create() {
  return new class { run() {} };
}`,
        },
        left: { [`index.${extension}`]: consumer },
        right: { [`index.${extension}`]: consumer },
      },
      (directories) => {
        const snapshots = Object.entries(directories).map(([name, root]) =>
          snapshotOf(root, name),
        );

        const sharedMissingPath = path.join(
          path.dirname(directories.library!),
          "node_modules",
          `${missing}.ts`,
        );

        observeFileSystem(test, (reads) => {
          const maps = buildFactsMaps(snapshots);

          const declaration = maps.library![`index.${extension}`]!.facts.find(
            (fact) => fact.role === "decl" && fact.name === "run",
          );

          assert.ok(declaration);

          for (const name of ["left", "right"]) {
            const call = maps[name]![`index.${extension}`]!.facts.find(
              (fact) => fact.role === "call" && fact.name === "run",
            );

            assert.deepEqual(call?.origin, {
              file: `index.${extension}`,
              symbol: declaration.symbol,
              repo: "library",
            });

            assert.equal(call?.originResolution?.source, "typescript");
          }

          // Оба проекта запрашивают один отсутствующий путь; повтор не нормализует его заново.
          assert.equal(reads.normalizations.get(sharedMissingPath), 1);

          assert.ok(
            (reads.stats.get(
              path.join(directories.library!, `index.${extension}`),
            ) ?? 0) > 0,
          );
        });
      },
    );
  });
}

it("caches file and directory status independently, including false", (test) => {
  withFixture({ "index.js": "export function run() {}" }, (root) => {
    const world = worldOf(root);
    const fileExists = world.fs.fileExists;
    const directoryExists = world.fs.directoryExists;

    const virtual = path.join(
      root,
      "node_modules",
      "library",
    );

    assert.ok(fileExists);
    assert.ok(directoryExists);

    observeFileSystem(test, (reads) => {
      for (let repeat = 0; repeat < 3; repeat += 1) {
        assert.equal(fileExists(virtual), false);
        assert.equal(directoryExists(virtual), true);
      }

      assert.equal(reads.stats.get(root), 2);
      assert.equal(reads.normalizations.get(virtual), 2);
    });
  });
});

it("caches undefined fallback separately for each status method", (test) => {
  withFixture({ "index.js": "export function run() {}" }, (root) => {
    const world = worldOf(root);

    const virtual = path.join(
      root,
      "node_modules",
      "unknown-cache-package",
      "index.js",
    );

    observeFileSystem(test, (reads) => {
      for (const read of [world.fs.fileExists, world.fs.directoryExists]) {
        assert.ok(read);

        for (let repeat = 0; repeat < 3; repeat += 1) {
          assert.equal(read(virtual), undefined);
        }
      }

      assert.equal(reads.normalizations.get(virtual), 2);
      assert.equal(reads.stats.size, 0);
    });
  });
});

it("propagates unexpected filesystem errors without caching them", (test) => {
  withFixture({ "index.js": "export function run() {}" }, (root) => {
    const world = worldOf(root);

    const virtual = path.join(
      root,
      "node_modules",
      "library",
    );

    const denied = Object.assign(new Error("fixture: access denied"), {
      code: "EACCES",
    });

    let failing = true;

    observeFileSystem(
      test,
      (reads) => {
        for (const read of [world.fs.fileExists, world.fs.directoryExists]) {
          assert.ok(read);

          for (let repeat = 0; repeat < 2; repeat += 1) {
            assert.throws(
              () => read(virtual),
              (error) => error === denied,
            );
          }
        }

        assert.equal(reads.stats.get(root), 4);
        failing = false;
        assert.equal(world.fs.fileExists!(virtual), false);
        assert.equal(world.fs.directoryExists!(virtual), true);
        assert.equal(world.fs.fileExists!(virtual), false);
        assert.equal(world.fs.directoryExists!(virtual), true);
        assert.equal(reads.stats.get(root), 6);
      },
      (file) => {
        if (file === root && failing) throw denied;
      },
    );
  });
});

for (const directory of [false, true]) {
  it(`starts with fresh status cache in each world (directory=${directory})`, () => {
    withFixture({ "index.js": "export function run() {}" }, (root) => {
      const relative = directory ? "created" : "created.js";
      const physical = path.join(root, relative);

      const virtual = path.join(
        root,
        "node_modules",
        "library",
        relative,
      );

      const first = worldOf(root);

      const read = (world: ReturnType<typeof worldOf>) =>
        directory
          ? world.fs.directoryExists!(virtual)
          : world.fs.fileExists!(virtual);

      assert.equal(read(first), false);

      if (directory) fs.mkdirSync(physical);

      else fs.writeFileSync(physical, "export function created() {}");

      assert.equal(read(first), false);
      const second = worldOf(root);
      assert.equal(read(second), true);
      fs.rmSync(physical, { recursive: true });
      assert.equal(read(second), true);
      assert.equal(read(worldOf(root)), false);
    });
  });
}

it("keeps readFile and realpath outside status caching", (test) => {
  withFixture({ "index.js": "export const value = 1;" }, (root) => {
    const world = worldOf(root);

    const virtual = path.join(
      root,
      "node_modules",
      "library",
      "index.js",
    );

    const readFile = world.fs.readFile;
    const realpath = world.fs.realpath;
    assert.ok(readFile);
    assert.ok(realpath);

    observeFileSystem(test, (reads) => {
      assert.equal(readFile(virtual), "export const value = 1;");
      fs.writeFileSync(path.join(root, "index.js"), "export const value = 2;");
      assert.equal(readFile(virtual), "export const value = 2;");
      const beforeRealpath = reads.normalizations.get(virtual) ?? 0;
      assert.equal(realpath(virtual), path.join(root, "index.js"));
      assert.equal(realpath(virtual), path.join(root, "index.js"));
      assert.equal(reads.normalizations.get(virtual), beforeRealpath + 2);
    });
  });
});
