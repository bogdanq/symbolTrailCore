import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture, withRepoFixtures } from "../../test/pipeline.ts";
import { createJavascriptPack } from "../lang/index.ts";
import { buildFileGraph } from "./build.ts";
import { resolvedImportsOf } from "./import-targets.ts";
import { addCrossRepoEdges, buildRepoIndex } from "./repo/repo-index.ts";

for (const extension of ["js", "ts"]) {
  it(`retains original import sources before file edges merge (${extension})`, () => {
    withFixture(
      {
        [`a.${extension}`]: "export const named = 1;",
        [`b.${extension}`]: "export default function B() {}",
        [`app.${extension}`]: `import { named } from "./a.${extension}";
export const load = () => flag ? import("./a") : import("./b.${extension}");
export const missing = () => import("./missing");`,
      },
      (root) => {
        const { fileMap, parsed, context } = buildFileGraph(
          root,
          createJavascriptPack(root),
        );

        const sources = resolvedImportsOf(context, `app.${extension}`);

        assert.ok(sources);

        assert.deepEqual(sources.get(`./a.${extension}`), {
          to: `a.${extension}`,
        });

        assert.deepEqual(sources.get("./a"), { to: `a.${extension}` });

        assert.deepEqual(sources.get(`./b.${extension}`), {
          to: `b.${extension}`,
        });

        assert.equal(sources.get("./missing"), null);
        assert.equal(fileMap[`app.${extension}`]?.out.length, 2);

        assert.deepEqual(fileMap[`app.${extension}`]?.out[0]?.specifiers, [
          "named",
        ]);

        for (const raw of parsed.get(`app.${extension}`)!.imports) {
          assert.equal("to" in raw, false);
          assert.equal("repo" in raw, false);
        }
      },
    );
  });

  it(`rebuilds local and foreign source targets after snapshot transfer (${extension})`, () => {
    withRepoFixtures(
      {
        ui: {
          "package.json": '{"name":"@example/ui"}',
          [`index.${extension}`]: "export default function Component() {}",
        },
        app: {
          [`local.${extension}`]: "export default function Local() {}",
          [`app.${extension}`]: `export const local = () => import("./local");
export const foreign = () => import("@example/ui");
export const missing = () => import("absent-package");`,
        },
      },
      (directories) => {
        const index = buildRepoIndex(
          [
            { name: "ui", path: directories.ui! },
            { name: "app", path: directories.app! },
          ],
          createJavascriptPack,
        );

        const original = index.snapshots.find(
          (snapshot) => snapshot.name === "app",
        )!;

        const first = resolvedImportsOf(original.context!, `app.${extension}`);

        assert.deepEqual(first?.get("./local"), { to: `local.${extension}` });

        assert.deepEqual(first?.get("@example/ui"), {
          to: `index.${extension}`,
          repo: "ui",
        });

        const transferred = structuredClone(index.snapshots);

        const application = transferred.find(
          (snapshot) => snapshot.name === "app",
        )!;

        assert.deepEqual(
          resolvedImportsOf(application.context!, `app.${extension}`),
          first,
        );

        const imports = Object.fromEntries(
          Object.entries(index.parsed).map(([repo, files]) => [
            repo,
            Object.fromEntries(
              [...files].map(([file, parsed]) => [file, parsed.imports]),
            ),
          ]),
        );

        addCrossRepoEdges(
          transferred,
          transferred.map((snapshot) => createJavascriptPack(snapshot.path)),
          imports,
        );

        const rebuilt = resolvedImportsOf(
          application.context!,
          `app.${extension}`,
        );

        assert.deepEqual(rebuilt, first);
        assert.equal(rebuilt?.get("absent-package"), null);

        imports.app![`app.${extension}`] = [];

        addCrossRepoEdges(
          transferred,
          transferred.map((snapshot) => createJavascriptPack(snapshot.path)),
          imports,
        );

        assert.equal(
          resolvedImportsOf(application.context!, `app.${extension}`)?.size,
          0,
        );
      },
    );
  });
}
