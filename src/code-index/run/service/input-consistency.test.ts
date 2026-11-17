import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { resolvedImportsOf } from "../../file-graph/import-targets.ts";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { acquireSharedContext } from "../resolve/source-provider.ts";
import { createIndexRequest } from "./client.ts";
import { createIndexExecution } from "./execution.ts";
import {
  BUDGET,
  fixture,
  pathAliasFixture,
  pathsConfiguration,
} from "./input-consistency-fixture.ts";
import { SourceRegistry } from "./sources.ts";

for (const extension of ["js", "ts"]) {
  for (const inherited of [false, true]) {
    it(`keeps ${inherited ? "extended UTF16" : "direct"} path aliases pinned across A-B-A (${extension})`, async (test) => {
      const { config, encode, original, request } = pathAliasFixture(
        test,
        extension,
        inherited,
      );

      let authorized = false;

      const execute = createIndexExecution(
        new SourceRegistry(),
        BUDGET,
        async (roots, _world, options) => {
          const index = buildRepoIndex(
            roots,
            createJavascriptPack,
            (done, total) => {
              if (done === total && done > 0)
                fs.writeFileSync(config, encode(`b.${extension}`));
            },
          );

          const snapshot = index.snapshots[0]!;

          assert.deepEqual(
            resolvedImportsOf(snapshot.context!, `app.${extension}`)?.get(
              "@target",
            ),
            { to: `a.${extension}` },
          );

          fs.writeFileSync(config, original);

          await acquireSharedContext({
            snapshots: index.snapshots,
            declarations: { app: {} },
          });

          await options?.beforePublish?.();
          authorized = true;
        },
      );

      await execute(
        request,
        new AbortController().signal,
        () => {},
      );

      assert.equal(authorized, true);
    });
  }
}

it("rejects a newly used nested config that disappears before publication", async (test) => {
  const root = fixture(test);
  fs.mkdirSync(path.join(root, "nested"));

  fs.writeFileSync(
    path.join(root, "tsconfig.json"),
    pathsConfiguration("a.ts"),
  );

  fs.writeFileSync(
    path.join(root, "nested/app.ts"),
    'import { value } from "@target"; export const result = value;',
  );

  fs.writeFileSync(path.join(root, "a.ts"), 'export const value = "A";');
  fs.writeFileSync(path.join(root, "b.ts"), 'export const value = "B";');
  const nested = path.join(root, "nested/tsconfig.json");

  const request = createIndexRequest(
    [{ path: root, name: "app" }],
    "app",
    {
      cwd: root,
      blame: false,
      vectors: false,
    },
  );

  let authorized = false;

  const execute = createIndexExecution(
    new SourceRegistry(),
    BUDGET,
    async (roots, _world, options) => {
      fs.writeFileSync(
        nested,
        JSON.stringify({
          compilerOptions: { baseUrl: "..", paths: { "@target": ["b.ts"] } },
        }),
      );

      buildRepoIndex(roots, createJavascriptPack);
      fs.unlinkSync(nested);
      await options?.beforePublish?.();
      authorized = true;
    },
  );

  await assert.rejects(
    execute(
      request,
      new AbortController().signal,
      () => {},
    ),
    /changed|disappeared|ENOENT/,
  );

  assert.equal(authorized, false);
});
