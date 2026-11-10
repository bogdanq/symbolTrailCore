import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openTscSession, sourceLinesOf } from "../session.ts";
import { createTscWorld } from "../world.ts";
import { snapshotOf } from "./source-fixtures.ts";
import type { TscSession } from "../session.ts";
import type { TscWorld } from "../world.ts";

export function verifyPinnedSource(
  directories: Record<string, string>,
  extension: string,
  mutation: string,
  provider: string,
  consumer: string,
) {
  const snapshots = Object.entries(directories).map(([name, root]) =>
    snapshotOf(root, name),
  );

  const app = snapshots.find((snapshot) => snapshot.name === "app")!;
  const sourceFile = path.join(app.path, `index.${extension}`);

  const providerFile = path.join(directories.library!, `index.${extension}`);

  const sources = new Map([
    [sourceFile, consumer],
    [providerFile, provider],
  ]);

  const world = createTscWorld(
    snapshots,
    {},
    {
      fileExists: (file) => (sources.has(file) ? true : undefined),
      readFile: (file) => sources.get(file),
    },
  );

  fs.writeFileSync(sourceFile, "export const unrelated = 1;");

  if (mutation === "edit") {
    fs.writeFileSync(providerFile, "export const replaced = 2;");
  }

  else if (mutation === "delete") {
    fs.rmSync(directories.library!, { recursive: true });
  }

  else {
    fs.renameSync(directories.library!, `${directories.library!}-moved`);
  }

  assert.equal(world.fs.directoryExists?.(directories.library!), true);

  const session = openTscSession(
    app.fileMap,
    undefined,
    world,
    true,
  );

  assert.ok(session);

  try {
    assertPinnedSession(
      session,
      world,
      providerFile,
      { extension, provider, consumer },
    );
  }

  finally {
    session.close();
  }
}

function assertPinnedSession(
  session: TscSession,
  world: TscWorld,
  providerFile: string,
  texts: { extension: string; provider: string; consumer: string },
) {
  const { extension, provider, consumer } = texts;

  const imported = session.project.program.raw
    .getSourceFiles()
    .find((file) => world.physicalPath(file.fileName) === providerFile);

  assert.equal(imported?.text, provider);
  assert.equal(session.sources.get(`index.${extension}`), consumer);

  assert.equal(
    sourceLinesOf(session, `index.${extension}`).lineAt(
      consumer.indexOf("export const"),
    ),
    2,
  );

  const diagnostics = session.project.program.raw.getSemanticDiagnostics();

  assert.deepEqual(
    diagnostics.map((diagnostic) => diagnostic.code),
    [],
  );
}
