/** Асинхронные запросы используют только провайдера своей области выполнения. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { createSharedFiles } from "../../ts-runtime/shared-files.ts";
import type { SemanticContext } from "./protocol.ts";
import { acquireSharedContext, withSourceProvider } from "./source-provider.ts";

it("keeps overlapping async provider scopes isolated and restores the default afterwards", async () => {
  const context: SemanticContext = { snapshots: [], declarations: {} };
  const first = createSharedFiles([]);
  const second = createSharedFiles([]);
  let firstCalls = 0;
  let secondCalls = 0;

  await Promise.all([
    withSourceProvider(
      async () => {
        firstCalls += 1;
        await Promise.resolve();

        return first;
      },
      async () => {
        await Promise.resolve();
        assert.equal((await acquireSharedContext(context)).sharedFiles, first);
      },
    ),
    withSourceProvider(
      async () => {
        secondCalls += 1;
        await Promise.resolve();

        return second;
      },
      async () => {
        await Promise.resolve();
        assert.equal((await acquireSharedContext(context)).sharedFiles, second);
      },
    ),
  ]);

  assert.equal(firstCalls, 1);
  assert.equal(secondCalls, 1);
  const fallback = await acquireSharedContext(context);
  assert.notEqual(fallback.sharedFiles, first);
  assert.notEqual(fallback.sharedFiles, second);
  assert.equal(context.sharedFiles, undefined);
});

it("preserves an explicitly captured source version without invoking a provider", async () => {
  const context: SemanticContext = {
    snapshots: [],
    declarations: {},
    sharedFiles: createSharedFiles([]),
  };

  await withSourceProvider(
    async () => {
      throw new Error("An existing source snapshot must be retained");
    },
    async () => assert.equal(await acquireSharedContext(context), context),
  );
});

it("rejects a provider snapshot that does not cover the requested files", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "source-provider-"));
  test.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, "index.ts"), "export const value = 1;");

  const { snapshots } = buildRepoIndex(
    [{ name: "app", path: directory }],
    createJavascriptPack,
  );

  const context: SemanticContext = { snapshots, declarations: {} };

  await assert.rejects(
    withSourceProvider(
      async () => createSharedFiles([]),
      () => acquireSharedContext(context),
    ),
    /Shared source snapshot has a different file set/,
  );

  assert.equal(context.sharedFiles, undefined);
});

it("checks expected content versions even when a provider returns every requested path", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "source-provider-"));
  test.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "index.ts");
  fs.writeFileSync(file, "export const value = 1;");

  const { snapshots } = buildRepoIndex(
    [{ name: "app", path: directory }],
    createJavascriptPack,
  );

  const context: SemanticContext = { snapshots, declarations: {} };
  fs.writeFileSync(file, "export const value = 2;");

  await assert.rejects(
    withSourceProvider(
      async (plan) => createSharedFiles(plan.files),
      () => acquireSharedContext(context),
    ),
    /Source changed before the TS snapshot/,
  );

  assert.equal(context.sharedFiles, undefined);
});

it("rejects different parsed versions of one physical path in the same request", async (test) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "source-provider-"));
  test.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "index.ts");
  fs.writeFileSync(file, "export const value = 1;");

  const first = buildRepoIndex(
    [{ name: "first", path: directory }],
    createJavascriptPack,
  ).snapshots[0]!;

  fs.writeFileSync(file, "export const value = 2;");

  const second = buildRepoIndex(
    [{ name: "second", path: directory }],
    createJavascriptPack,
  ).snapshots[0]!;

  await assert.rejects(
    acquireSharedContext({ snapshots: [first, second], declarations: {} }),
    /Source changed before the TS snapshot/,
  );
});
