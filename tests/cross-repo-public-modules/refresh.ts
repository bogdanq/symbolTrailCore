import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import type { RootInput } from "../../src/code-index/file-graph/repo/index.ts";
import { createJavascriptPack } from "../../src/code-index/lang/index.ts";
import {
  buildSnapshotWork,
  stampCrossRepoOnWorks,
} from "../../src/code-index/run/snapshot/index.ts";
import { persistRoot } from "../../src/code-index/run/pipeline/index.ts";
import { openIndex, readFactsMap } from "../../src/sqlite/store.ts";
import { write } from "./support.ts";

it("refreshes foreign origins after exposes, sourceRoot and alias changes across serialized snapshots and SQLite", async () => {
  const host = fs.mkdtempSync(path.join(os.tmpdir(), "public-module-refresh-"));

  const remote: RootInput & { name: string } = {
    name: "remote",
    path: path.join(host, "remote"),
    alias: "core",
    sourceRoot: "src",
  };

  const app = { name: "app", path: path.join(host, "app") };
  const roots = [remote, app];
  const dbPath = path.join(host, "index.sqlite");
  const db = openIndex(dbPath);

  const configure = (target: string) =>
    write(
      remote.path,
      "rspack.dev.ts",
      `const exposes = { component: "./${target}/index" }; new ModuleFederationPlugin({ name: "other-name", exposes });`,
    );

  try {
    for (const directory of ["src", "client"]) {
      write(
        remote.path,
        `${directory}/index.ts`,
        'export * from "./impl";',
      );

      write(
        remote.path,
        `${directory}/impl.tsx`,
        "export const Component = () => null;",
      );
    }

    configure("src");

    write(
      app.path,
      "App.tsx",
      'import { Component as Entry } from "core/index"; import { Component as Exposed } from "core/component"; const a = <Entry />; const b = <Exposed />;',
    );

    const build = async (
      entry: string | undefined,
      exposed: string | undefined,
    ) => {
      const works = await Promise.all(
        roots.map(async (root) =>
          structuredClone(
            await buildSnapshotWork({ ...root, dbPath, deferTypes: true }),
          ),
        ),
      );

      stampCrossRepoOnWorks(
        works,
        roots.map((root) => createJavascriptPack(root.path)),
        undefined,
        db,
      );

      for (const work of works) {
        const root = roots.find((input) => input.name === work.name)!;

        await persistRoot(
          db,
          work.name,
          work.path,
          work.fileMap,
          null,
          root,
          work.pkg,
          work.factsMap,
          {
            quiet: work.quiet,
            plan: work.plan ?? undefined,
            git: work.git,
            syntax: work.syntax,
            configuration: work.configuration,
          },
        );
      }

      const facts = readFactsMap(db, "app")["App.tsx"]!.facts;

      for (const [name, directory] of [
        ["Entry", entry],
        ["Exposed", exposed],
      ] as const) {
        const call = facts.find(
          (fact) => fact.role === "call" && fact.name === name,
        )!;

        assert.ok(call);

        if (!directory) {
          assert.equal(call.origin, undefined);

          continue;
        }

        const file = `${directory}/impl.tsx`;

        const decl = readFactsMap(db, "remote")[file]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "Component",
        )!;

        assert.deepEqual(call.origin, {
          file,
          symbol: decl.symbol,
          repo: "remote",
        });
      }
    };

    await build("src", "src");
    await build("src", "src");
    configure("client");
    await build("src", "client");
    remote.exposes = { component: "./src/index" };
    await build("src", "src");
    await build("src", "src");
    remote.exposes = { "./component": "./client/index" };
    await build("src", "client");
    remote.exposes = {};
    await build("src", undefined);
    delete remote.exposes;
    await build("src", "client");
    remote.sourceRoot = "client";
    await build("client", "client");
    remote.alias = "renamed";
    await build(undefined, undefined);
  }

  finally {
    db.close();
    fs.rmSync(host, { recursive: true, force: true });
  }
});
