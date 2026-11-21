import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { IndexRun } from "../../../cli/args.ts";
import type { WatchKind } from "./classify.ts";
import { createSourceWatch } from "./sources.ts";

type Notice = {
  file: string;
  kind: WatchKind;
  exists: boolean;
};

function fixture(test: TestContext) {
  const directory = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "watch-source-links-")),
  );

  const root = path.join(directory, "app");
  const catalog = path.join(directory, "roots.json");
  const events: Notice[] = [];
  const errors: unknown[] = [];

  const watcher = createSourceWatch(
    catalog,
    (file, kind) => events.push({ file, kind, exists: fs.existsSync(file) }),
    (error) => errors.push(error),
  );

  const run: IndexRun = {
    world: "fixture",
    roots: [{ name: "app", path: root }],
  };

  test.after(() => {
    watcher.close();
    fs.rmSync(directory, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });

  fs.mkdirSync(root);
  fs.writeFileSync(catalog, "{}");

  return { directory, root, events, errors, watcher, run };
}

type Fixture = ReturnType<typeof fixture>;

async function waitFor(condition: () => boolean, description: string) {
  const deadline = Date.now() + 6500;

  while (!condition() && Date.now() < deadline) {
    await delay(25);
  }

  assert.ok(condition(), description);
}

async function observeReady(state: Fixture) {
  const ready = path.join(state.root, "ready.ts");
  const start = state.events.length;

  await waitFor(() => {
    state.watcher.check();

    if (state.events.slice(start).some((event) => event.file === ready)) {
      return true;
    }

    fs.writeFileSync(ready, `export const ready = ${Date.now()};\n`);

    return false;
  }, "the source watcher must observe changes before testing links");
}

function initialLink(target: string, link: string) {
  fs.symlinkSync(
    target,
    link,
    "file",
  );

  // Первоначальный обход не должен подменять событие изменения цели ссылки.
  const oldTime = new Date(Date.now() - 10000);

  fs.utimesSync(
    target,
    oldTime,
    oldTime,
  );

  fs.lutimesSync(
    link,
    oldTime,
    oldTime,
  );
}

it(
  "observes shared external file targets and their deletion and recreation through every alias",
  { timeout: 25000 },
  async (test) => {
    const state = fixture(test);
    const target = path.join(state.directory, "target.ts");

    const aliases = [
      path.join(state.root, "first.ts"),
      path.join(state.root, "second.ts"),
    ];

    fs.writeFileSync(target, "export const value = 1;\n");

    for (const alias of aliases) initialLink(target, alias);

    state.watcher.refresh(state.run);
    await observeReady(state);
    state.events.length = 0;
    fs.writeFileSync(target, "export const value = 2;\n");

    await waitFor(
      () =>
        aliases.every((alias) =>
          state.events.some(
            (event) => event.file === alias && event.kind === "source",
          ),
        ),
      "changing a target must invalidate every indexed alias",
    );

    state.events.length = 0;
    fs.unlinkSync(target);

    await waitFor(
      () =>
        aliases.every((alias) =>
          state.events.some((event) => event.file === alias && !event.exists),
        ),
      "deleting a target must invalidate every indexed alias",
    );

    state.watcher.refresh(state.run);
    state.events.length = 0;
    fs.writeFileSync(target, "export const value = 3;\n");

    await waitFor(
      () =>
        aliases.every((alias) =>
          state.events.some((event) => event.file === alias && event.exists),
        ),
      "recreating a target must invalidate every indexed alias",
    );
  },
);

it(
  "releases external directory subscriptions after retargeting and removing a file link",
  { timeout: 25000 },
  async (test) => {
    const nativeWatch = fs.watch;
    const active = new Map<fs.FSWatcher, string>();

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

        active.set(watcher, path.resolve(filename.toString()));
        watcher.once("close", () => active.delete(watcher));

        return watcher;
      },
    );

    const state = fixture(test);
    const firstDirectory = path.join(state.directory, "first-target");
    const secondDirectory = path.join(state.directory, "second-target");
    const first = path.join(firstDirectory, "target.ts");
    const second = path.join(secondDirectory, "target.ts");
    const link = path.join(state.root, "linked.ts");

    const watching = (directory: string) =>
      [...active.values()].some((file) => file === directory);

    fs.mkdirSync(firstDirectory);
    fs.mkdirSync(secondDirectory);
    fs.writeFileSync(first, "export const value = 1;\n");
    fs.writeFileSync(second, "export const value = 2;\n");
    initialLink(first, link);
    state.watcher.refresh(state.run);
    await observeReady(state);

    await waitFor(
      () => watching(firstDirectory),
      "the initial external target directory must be watched",
    );

    state.events.length = 0;
    fs.unlinkSync(link);

    fs.symlinkSync(
      second,
      link,
      "file",
    );

    await waitFor(
      () => state.events.some((event) => event.file === link),
      "retargeting a link must notify the indexer",
    );

    state.watcher.refresh(state.run);

    await waitFor(
      () => !watching(firstDirectory) && watching(secondDirectory),
      "retargeting must close the old target subscription",
    );

    state.events.length = 0;
    fs.writeFileSync(first, "export const obsolete = 3;\n");
    await observeReady(state);

    assert.ok(
      state.events.every((event) => event.file !== link),
      "the old target must stop invalidating the link",
    );

    state.events.length = 0;
    fs.writeFileSync(second, "export const current = 4;\n");

    await waitFor(
      () => state.events.some((event) => event.file === link),
      "the new target must invalidate the link",
    );

    state.events.length = 0;
    fs.unlinkSync(link);

    await waitFor(
      () => state.events.some((event) => event.file === link && !event.exists),
      "removing the link must notify the indexer",
    );

    state.watcher.refresh(state.run);

    await waitFor(
      () => !watching(firstDirectory) && !watching(secondDirectory),
      "removing the link must close its external subscriptions",
    );

    state.events.length = 0;
    fs.writeFileSync(second, "export const removed = 5;\n");
    await observeReady(state);

    assert.ok(
      state.events.every((event) => event.file !== link),
      "a removed link must stop producing notifications",
    );

    const nested = path.join(state.root, "nested");
    const nestedLink = path.join(nested, "linked.ts");
    fs.mkdirSync(nested);

    fs.symlinkSync(
      first,
      nestedLink,
      "file",
    );

    await waitFor(
      () => watching(firstDirectory),
      "a link in a new subtree must attach its external target",
    );

    state.events.length = 0;
    fs.rmSync(nested, { recursive: true });

    await waitFor(
      () => state.events.some((event) => event.file.startsWith(nested)),
      "removing a linked subtree must notify the indexer",
    );

    state.watcher.refresh(state.run);

    await waitFor(
      () => !watching(firstDirectory),
      "removing a subtree must release its descendant link targets",
    );
  },
);

it(
  "keeps directory links shallow until explicitly selected as roots",
  { timeout: 20000 },
  async (test) => {
    const state = fixture(test);
    const target = path.join(state.directory, "linked-directory");
    const nested = path.join(target, "nested");
    const link = path.join(state.root, "linked");
    const entry = path.join(nested, "entry.ts");

    const indexed = path.join(
      link,
      "nested",
      "entry.ts",
    );

    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(entry, "export const value = 1;\n");

    fs.symlinkSync(
      target,
      link,
      process.platform === "win32" ? "junction" : "dir",
    );

    state.watcher.refresh(state.run);
    await observeReady(state);
    state.events.length = 0;
    fs.writeFileSync(entry, "export const implicit = 2;\n");
    await observeReady(state);

    assert.ok(
      state.events.every(
        (event) => !event.file.startsWith(`${link}${path.sep}`),
      ),
      "an implicit directory link must not expand the watched tree",
    );

    state.run.roots.push({ name: "linked", path: path.join(link, "nested") });
    state.watcher.refresh(state.run);
    state.events.length = 0;

    await waitFor(() => {
      if (state.events.some((event) => event.file === indexed)) return true;

      fs.writeFileSync(entry, `export const explicit = ${Date.now()};\n`);

      return false;
    }, "an explicitly selected linked root must report its logical source path");
  },
);

it(
  "maps events for a top-level symlink root back to its selected path",
  { timeout: 15000 },
  async (test) => {
    const state = fixture(test);
    const target = path.join(state.directory, "physical-root");
    const entry = path.join(target, "entry.ts");
    const indexed = path.join(state.root, "entry.ts");

    fs.rmdirSync(state.root);
    fs.mkdirSync(target);

    fs.symlinkSync(
      target,
      state.root,
      process.platform === "win32" ? "junction" : "dir",
    );

    state.watcher.refresh(state.run);
    await observeReady(state);
    state.events.length = 0;
    fs.writeFileSync(entry, "export const physical = 1;\n");

    await waitFor(
      () =>
        state.events.some(
          (event) => event.file === indexed && event.kind === "source",
        ),
      "physical changes must invalidate the selected symlink root path",
    );

    assert.ok(
      state.events.every((event) => event.file !== entry),
      "the physical root path must not replace the selected indexed path",
    );

    const nextTarget = path.join(state.directory, "next-physical-root");
    const nextEntry = path.join(nextTarget, "entry.ts");
    fs.mkdirSync(nextTarget);
    state.events.length = 0;
    fs.unlinkSync(state.root);

    fs.symlinkSync(
      nextTarget,
      state.root,
      process.platform === "win32" ? "junction" : "dir",
    );

    await waitFor(
      () => state.events.some((event) => event.file === state.root),
      "retargeting a selected root must notify the indexer",
    );

    state.watcher.refresh(state.run);
    await observeReady(state);
    state.events.length = 0;
    fs.writeFileSync(nextEntry, "export const retargeted = 2;\n");

    await waitFor(
      () =>
        state.events.some(
          (event) => event.file === indexed && event.kind === "source",
        ),
      "the retargeted root must keep reporting the selected indexed path",
    );
  },
);

it(
  "discovers a missing config parent created as a directory link",
  { timeout: 15000 },
  async (test) => {
    const state = fixture(test);
    const settings = path.join(state.directory, "settings");
    const external = path.join(settings, "base.json");
    const linked = path.join(state.root, ".settings");
    const indexed = path.join(linked, "base.json");
    fs.mkdirSync(settings);
    fs.writeFileSync(external, "{}");

    fs.writeFileSync(
      path.join(state.root, "tsconfig.json"),
      JSON.stringify({ extends: "./.settings/base.json" }),
    );

    state.watcher.refresh(state.run);
    await observeReady(state);
    state.events.length = 0;

    fs.symlinkSync(
      settings,
      linked,
      process.platform === "win32" ? "junction" : "dir",
    );

    await waitFor(
      () =>
        state.events.some(
          (event) => event.file === linked && event.kind === "resolution",
        ),
      "creating the linked config parent must notify the indexer",
    );

    state.watcher.refresh(state.run);
    state.events.length = 0;
    fs.writeFileSync(external, '{"compilerOptions":{"baseUrl":"."}}');

    await waitFor(
      () =>
        state.events.some(
          (event) => event.file === indexed && event.kind === "resolution",
        ),
      "changes through the linked config directory must stay observed",
    );
  },
);
