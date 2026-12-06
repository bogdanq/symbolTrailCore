import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { IndexRun } from "../../../cli/args.ts";
import type { WatchKind } from "./classify.ts";

type Notice = {
  file: string;
  kind: WatchKind;
  exists: boolean;
};

type SourceWatch = ReturnType<
  (typeof import("./sources.ts"))["createSourceWatch"]
>;

async function fixture(
  test: TestContext,
  options: { catalogRelative?: string; missingCatalog?: boolean } = {},
) {
  const directory = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "source-watch-")),
  );

  const root = path.join(directory, "app");

  const catalog = path.join(
    directory,
    options.catalogRelative ?? "index-roots.json",
  );

  const events: Notice[] = [];
  const errors: unknown[] = [];
  let watch: SourceWatch | undefined;

  test.after(() => {
    watch?.close();
    fs.rmSync(directory, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });

  fs.mkdirSync(root);

  if (!options.missingCatalog) {
    fs.mkdirSync(path.dirname(catalog), { recursive: true });
    fs.writeFileSync(catalog, "{}");
  }

  const { createSourceWatch } = await import("./sources.ts");

  watch = createSourceWatch(
    catalog,
    (file, kind) => events.push({ file, kind, exists: fs.existsSync(file) }),
    (error) => errors.push(error),
  );

  const run: IndexRun = {
    world: "fixture",
    roots: [{ name: "fixture", path: root }],
  };

  return { directory, root, catalog, events, errors, watch, run };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

it("refreshes source subscriptions when a root's exclusions change", async (test) => {
  const state = await fixture(test);
  const generated = path.join(state.root, "generated");
  const ignoredFile = path.join(state.root, "skip.ts");
  const ignoredChild = path.join(generated, "inside.ts");
  const visible = path.join(state.root, "visible.ts");
  const exclude = ["generated/", "skip.ts", "visible.ts/"];

  fs.mkdirSync(generated);
  fs.writeFileSync(ignoredFile, "export const skip = 0;");
  fs.writeFileSync(ignoredChild, "export const inside = 0;");

  state.watch.refresh({
    ...state.run,
    roots: [{ path: state.root, exclude }],
  });

  await observeFile(state, visible);
  const start = state.events.length;
  fs.writeFileSync(ignoredFile, "export const skip = 1;");
  fs.writeFileSync(ignoredChild, "export const inside = 1;");
  await observeFile(state, visible);

  assert.ok(
    state.events
      .slice(start)
      .every(
        (event) => event.file !== ignoredFile && !inside(generated, event.file),
      ),
  );

  state.watch.refresh({
    ...state.run,
    roots: [{ path: state.root, exclude }, { path: generated }],
  });

  await observeFile(state, ignoredChild);

  state.watch.refresh(state.run);
  await observeFile(state, ignoredFile);
});

async function waitFor(condition: () => boolean, description: string) {
  const deadline = Date.now() + 6000;

  while (!condition() && Date.now() < deadline) {
    await delay(25);
  }

  assert.ok(condition(), description);
}

async function observeFile(state: Fixture, file: string) {
  const start = state.events.length;
  const deadline = Date.now() + 6000;

  while (Date.now() < deadline) {
    fs.writeFileSync(file, `export const revision = ${Date.now()};\n`);
    await delay(25);
    state.watch.check();

    if (state.events.slice(start).some((event) => event.file === file)) return;
  }

  assert.fail(`watch did not observe ${file}`);
}

function inside(parent: string, file: string): boolean {
  const relative = path.relative(parent, file);

  return (
    relative === "" ||
    (!path.isAbsolute(relative) &&
      relative !== ".." &&
      !relative.startsWith(`..${path.sep}`))
  );
}

it(
  "watches only included directories and reuses native subscriptions across refreshes",
  { timeout: 20000 },
  async (test) => {
    const nativeWatch = fs.watch;
    const opened: { file: string; recursive: boolean }[] = [];
    const active = new Set<fs.FSWatcher>();
    let recording = true;

    test.mock.method(
      fs,
      "watch",
      (
        filename: fs.PathLike,
        options: fs.WatchOptions = {},
        listener?: (
          event: fs.WatchEventType,
          file: string | Buffer | null,
        ) => void,
      ) => {
        const watcher = nativeWatch(
          filename,
          options,
          listener ?? (() => {}),
        );

        if (recording) {
          const file =
            filename instanceof URL
              ? fileURLToPath(filename)
              : filename.toString();

          opened.push({
            file: path.resolve(file),
            recursive: options.recursive ?? false,
          });

          active.add(watcher);
          watcher.once("close", () => active.delete(watcher));
        }

        return watcher;
      },
    );

    syncBuiltinESMExports();

    test.after(() => {
      recording = false;
      test.mock.restoreAll();
      syncBuiltinESMExports();
    });

    const state = await fixture(test);
    const source = path.join(state.root, "src");
    const nested = path.join(source, "lib");
    fs.mkdirSync(nested, { recursive: true });

    for (let index = 0; index < 10000; index += 1) {
      fs.writeFileSync(
        path.join(nested, `file-${index}.ts`),
        "export const value = 1;\n",
      );
    }

    for (const name of [
      "node_modules",
      ".git",
      "dist",
      "build",
      "coverage",
      "indexes",
      "keys_examples",
      ".cache",
    ]) {
      const excluded = path.join(
        state.root,
        name,
        "nested",
      );

      fs.mkdirSync(excluded, { recursive: true });

      fs.writeFileSync(
        path.join(excluded, "ignored.ts"),
        "export const ignored = 1;\n",
      );
    }

    state.run.roots.push({ name: "nested", path: source });
    state.watch.refresh(state.run);
    await observeFile(state, path.join(nested, "ready.ts"));
    const initial = opened.length;

    const sourceSubscriptions = opened.filter((entry) =>
      inside(state.root, entry.file),
    );

    assert.ok(opened.every((entry) => !entry.recursive));
    assert.ok(opened.every((entry) => fs.statSync(entry.file).isDirectory()));

    assert.deepEqual(
      new Set(sourceSubscriptions.map((entry) => entry.file)),
      new Set([state.root, source, nested]),
    );

    assert.equal(sourceSubscriptions.length, 3);

    for (let build = 0; build < 10; build += 1) state.watch.refresh(state.run);

    await observeFile(state, path.join(nested, "ready.ts"));

    assert.equal(
      opened.length,
      initial,
      "unchanged scopes must keep their native subscriptions",
    );

    state.watch.close();

    await waitFor(
      () => active.size === 0,
      "close must release the native subscriptions",
    );
  },
);

it(
  "recovers from ENOSPC through polling and reports the fallback",
  { timeout: 20000 },
  async (test) => {
    const directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "watch-fallback-")),
    );

    const root = path.join(directory, "app");
    const entry = path.join(root, "entry.ts");
    const catalog = path.join(directory, "index-roots.json");
    const worker = path.join(directory, "fallback.mjs");

    const sourceUrl = pathToFileURL(
      path.resolve("src/code-index/run/watch/sources.ts"),
    ).href;

    fs.mkdirSync(root);
    fs.writeFileSync(entry, "initial");
    fs.writeFileSync(catalog, "{}");

    fs.writeFileSync(
      worker,
      [
        'import fs from "node:fs";',
        'import path from "node:path";',
        'import { syncBuiltinESMExports } from "node:module";',
        `const root = ${JSON.stringify(root)};`,
        `const entry = ${JSON.stringify(entry)};`,
        `const catalog = ${JSON.stringify(catalog)};`,
        "const nativeWatch = fs.watch;",
        "fs.watch = (filename, ...args) => {",
        "  if (path.resolve(filename.toString()) === root) {",
        '    throw Object.assign(new Error("simulated inotify limit"), { code: "ENOSPC" });',
        "  }",
        "  return nativeWatch(filename, ...args);",
        "};",
        "syncBuiltinESMExports();",
        `const { createSourceWatch } = await import(${JSON.stringify(sourceUrl)});`,
        "let observedFirst = false;",
        "const watch = createSourceWatch(catalog, (file) => {",
        "  if (file !== entry || !fs.existsSync(file)) return;",
        '  const value = fs.readFileSync(file, "utf8");',
        '  if (value === "first" && !observedFirst) {',
        "    observedFirst = true;",
        '    process.stdout.write("FIRST\\n");',
        "  }",
        '  if (value === "second") {',
        '    process.stdout.write("SECOND\\n");',
        "    watch.close();",
        "  }",
        "}, (error) => { throw error; });",
        'watch.refresh({ world: "fixture", roots: [{ name: "fixture", path: root }] });',
      ].join("\n"),
    );

    const child = spawn(
      process.execPath,
      ["--import", "tsx", worker],
      { stdio: ["ignore", "pipe", "pipe"] },
    );

    const closed = once(child, "close");
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (data: Buffer) => {
      stdout += data.toString();
    });

    child.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    test.after(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
      }

      fs.rmSync(directory, { recursive: true, force: true });
    });

    await waitFor(
      () => stderr.includes("Watchpack polls the directories it cannot watch"),
      "ENOSPC must produce a polling fallback diagnostic",
    );

    assert.match(stderr, /ENOSPC|simulated inotify limit/);
    fs.writeFileSync(entry, "first");

    await waitFor(
      () => stdout.includes("FIRST"),
      "fallback must observe the first change",
    );

    fs.writeFileSync(entry, "second");

    await waitFor(
      () => stdout.includes("SECOND"),
      "fallback must observe later changes",
    );

    const [code, signal] = await closed;

    assert.equal(
      code,
      0,
      stderr,
    );

    assert.equal(signal, null);
  },
);

it(
  "observes new trees, atomic replacement, removals and changed roots",
  { timeout: 25000 },
  async (test) => {
    const state = await fixture(test);
    state.watch.refresh(state.run);
    await observeFile(state, path.join(state.root, "ready.ts"));

    const created = path.join(
      state.root,
      "new",
      "nested",
    );

    const entry = path.join(created, "entry.ts");
    const start = state.events.length;
    fs.mkdirSync(created, { recursive: true });
    fs.writeFileSync(entry, "export const value = 1;\n");

    await waitFor(
      () =>
        state.events
          .slice(start)
          .some((event) => inside(state.root, event.file)),
      "creating a tree must notify the indexer",
    );

    await observeFile(state, entry);
    const replacement = path.join(created, ".replacement.tmp");
    const atomicStart = state.events.length;
    fs.writeFileSync(replacement, "export const value = 2;\n");
    fs.renameSync(replacement, entry);

    await waitFor(
      () =>
        state.events.slice(atomicStart).some((event) => event.file === entry),
      "atomic replacement must notify the indexer",
    );

    await observeFile(state, entry);
    const removedStart = state.events.length;
    fs.rmSync(path.join(state.root, "new"), { recursive: true });

    await waitFor(
      () =>
        state.events
          .slice(removedStart)
          .some((event) => !event.exists && inside(state.root, event.file)),
      "removing a source tree must notify the indexer",
    );

    const nextRoot = path.join(state.directory, "next");
    fs.mkdirSync(nextRoot);
    state.run.roots = [{ name: "next", path: nextRoot }];
    state.watch.refresh(state.run);
    await observeFile(state, path.join(nextRoot, "ready.ts"));
    const switchedStart = state.events.length;

    fs.writeFileSync(
      path.join(state.root, "removed-root.ts"),
      "export const stale = 1;\n",
    );

    await observeFile(state, path.join(nextRoot, "ready.ts"));

    assert.ok(
      state.events
        .slice(switchedStart)
        .every((event) => !inside(state.root, event.file)),
      "removed roots must stop producing source notifications",
    );
  },
);

it(
  "observes external config dependencies, new ancestor configs and catalog replacement",
  { timeout: 20000 },
  async (test) => {
    const state = await fixture(test, {
      catalogRelative: "app/.state/control/index-roots.json",
      missingCatalog: true,
    });

    const settings = path.join(state.directory, "settings");
    const external = path.join(settings, "aliases.json");

    const hidden = path.join(
      state.root,
      ".settings",
      "base.json",
    );

    const late = path.join(
      settings,
      "late",
      "aliases.json",
    );

    fs.mkdirSync(settings);

    fs.writeFileSync(
      external,
      JSON.stringify({
        compilerOptions: { paths: { "@target": ["./entry.ts"] } },
      }),
    );

    fs.writeFileSync(
      path.join(state.root, "tsconfig.json"),
      JSON.stringify({
        extends: "../settings/aliases.json",
        references: [
          { path: "../settings/late/aliases.json" },
          { path: "./.settings/base.json" },
        ],
      }),
    );

    state.watch.refresh(state.run);
    await observeFile(state, path.join(state.root, "ready.ts"));
    const configStart = state.events.length;

    fs.writeFileSync(
      external,
      JSON.stringify({
        compilerOptions: { paths: { "@target": ["./other.ts"] } },
      }),
    );

    await waitFor(
      () =>
        state.events
          .slice(configStart)
          .some(
            (event) => event.file === external && event.kind === "resolution",
          ),
      "extended configs outside the source root must be observed",
    );

    const missingStart = state.events.length;
    fs.mkdirSync(path.dirname(late));
    fs.writeFileSync(late, "{}");

    await waitFor(
      () =>
        state.events
          .slice(missingStart)
          .some(
            (event) => event.kind === "resolution" && inside(event.file, late),
          ),
      "missing external configs must be detected when their parent appears",
    );

    state.watch.refresh(state.run);
    const lateStart = state.events.length;
    fs.writeFileSync(late, '{"compilerOptions":{"baseUrl":"."}}');

    await waitFor(
      () =>
        state.events
          .slice(lateStart)
          .some((event) => event.file === late && event.kind === "resolution"),
      "a newly discovered config must remain observed after refresh",
    );

    const hiddenStart = state.events.length;
    fs.mkdirSync(path.dirname(hidden));
    fs.writeFileSync(hidden, "{}");

    await waitFor(
      () =>
        state.events
          .slice(hiddenStart)
          .some(
            (event) =>
              event.kind === "resolution" && inside(event.file, hidden),
          ),
      "an explicitly referenced config must survive hidden-directory exclusions",
    );

    state.watch.refresh(state.run);
    const hiddenChangeStart = state.events.length;
    fs.writeFileSync(hidden, '{"compilerOptions":{"baseUrl":"."}}');

    await waitFor(
      () =>
        state.events
          .slice(hiddenChangeStart)
          .some(
            (event) => event.file === hidden && event.kind === "resolution",
          ),
      "an explicitly referenced hidden config must remain watched",
    );

    const ancestor = path.join(state.directory, "tsconfig.custom.json");
    const ancestorStart = state.events.length;
    fs.writeFileSync(ancestor, "{}");

    await waitFor(
      () =>
        state.events
          .slice(ancestorStart)
          .some(
            (event) => event.file === ancestor && event.kind === "resolution",
          ),
      "new ancestor configs must be discovered",
    );

    const missingCatalogStart = state.events.length;
    fs.mkdirSync(path.dirname(state.catalog), { recursive: true });
    fs.writeFileSync(state.catalog, "{}");

    await waitFor(
      () =>
        state.events
          .slice(missingCatalogStart)
          .some(
            (event) =>
              event.kind === "catalog" && inside(event.file, state.catalog),
          ),
      "the catalog must be detected when an initially absent hidden parent appears",
    );

    state.watch.refresh(state.run);
    const temporary = path.join(path.dirname(state.catalog), "catalog.tmp");
    const catalogStart = state.events.length;
    fs.writeFileSync(temporary, '{"roots":[]}');
    fs.renameSync(temporary, state.catalog);

    await waitFor(
      () =>
        state.events
          .slice(catalogStart)
          .some(
            (event) => event.file === state.catalog && event.kind === "catalog",
          ),
      "atomic catalog replacement must be observed",
    );
  },
);
