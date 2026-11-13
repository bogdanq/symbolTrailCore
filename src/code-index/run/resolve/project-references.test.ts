import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { it } from "node:test";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { contextOf } from "./job-context.ts";
import { planSemanticProjects } from "./project-plan.ts";
import { fixtureRepos } from "./tests/resolve-fixture.ts";

for (const extension of ["js", "ts"]) {
  it(`переиспользует references parse без повторного чтения исходника (${extension})`, (test) => {
    const entry = `entry.${extension}`;

    const directories = fixtureRepos(test, {
      first: {
        [entry]:
          "/// <reference path='../second/ambient.d.ts' />\nexport const value = 1;",
      },
      second: { "ambient.d.ts": "declare const ambient: string;" },
    });

    const roots = Object.entries(directories).map(([name, root]) => ({
      name,
      path: root,
    }));

    const { snapshots } = buildRepoIndex(roots, createJavascriptPack);

    const sources = new Set(
      snapshots.flatMap((snapshot) =>
        Object.values(snapshot.fileMap).map((file) => file.absPath),
      ),
    );

    const original = fs.readFileSync;
    let reads = 0;

    test.mock.method(
      fs,
      "readFileSync",
      (...args: Parameters<typeof fs.readFileSync>) => {
        if (typeof args[0] === "string" && sources.has(args[0])) reads += 1;

        return original(...args);
      },
    );

    syncBuiltinESMExports();
    test.after(() => syncBuiltinESMExports());
    const context = contextOf(snapshots, {});

    const planned = planSemanticProjects(
      context,
      snapshots,
      [],
    );

    assert.deepEqual(planned.context.dependencies?.first, ["second"]);
    assert.equal(reads, 0);
  });
}
