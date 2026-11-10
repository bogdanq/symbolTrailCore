import fs from "node:fs";
import path from "node:path";
import { buildFileGraph } from "../../../file-graph/build.ts";
import type { RootSnapshot } from "../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import {
  createSharedFiles,
  openSharedFileSystem,
} from "../../../ts-runtime/shared-files.ts";
import { closePersistentTscSessions } from "../persistent-session.ts";
import { createTscWorld } from "../world.ts";
import type { TestContext } from "node:test";

export function snapshotOf(root: string, name: string): RootSnapshot {
  return {
    name,
    path: root,
    fileMap: buildFileGraph(root, createJavascriptPack(root)).fileMap,
  };
}

export function linkedSourceFixture(directories: Record<string, string>) {
  const linked = path.join(path.dirname(directories.app!), "library");

  fs.symlinkSync(
    directories.original!,
    linked,
    "dir",
  );

  const app = snapshotOf(directories.app!, "app");
  const library = snapshotOf(linked, "library");
  const indexed = [app, library];

  const sources = createSharedFiles(
    indexed.flatMap((snapshot) =>
      Object.values(snapshot.fileMap).map((file) => file.absPath),
    ),
  );

  const world = createTscWorld(
    indexed,
    {},
    openSharedFileSystem(sources),
  );

  fs.unlinkSync(linked);

  fs.symlinkSync(
    directories.replacement!,
    linked,
    "dir",
  );

  return { app, world };
}

export function persistentMode(test: TestContext, persistent: boolean) {
  const previous = process.env.FILEGRAPH_PERSISTENT_TS;
  process.env.FILEGRAPH_PERSISTENT_TS = persistent ? "1" : "0";

  test.after(() => {
    closePersistentTscSessions();

    if (previous === undefined) delete process.env.FILEGRAPH_PERSISTENT_TS;

    else process.env.FILEGRAPH_PERSISTENT_TS = previous;
  });
}
