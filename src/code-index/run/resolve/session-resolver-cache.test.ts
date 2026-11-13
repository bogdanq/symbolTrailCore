import assert from "node:assert/strict";
import { it } from "node:test";
import { NodeHandle, type Project } from "../../ts-runtime/sync.ts";
import { SyntaxKind } from "../../ts-runtime/ast.ts";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildFactsMaps } from "../../fact-graph/builder/build.ts";
import { buildFactsMapsInParallel } from "./resolve.ts";
import {
  fixtureRepos,
  assertCatalogsEqual,
  outsidePackage,
} from "./tests/resolve-fixture.ts";

for (const extension of ["js", "ts"]) {
  it(`reuses resolved method targets across file jobs (${extension})`, async (test) => {
    const consumers = ["first", "second", "third"];

    const entry = `import { Shared } from "./shared";
import { external } from "outside";
const service = new Shared();
service.work();
external("text");`;

    const directories = fixtureRepos(test, {
      app: {
        ...outsidePackage(),
        [`shared.${extension}`]: "export class Shared { work() { return 1; } }",
        ...Object.fromEntries(
          consumers.map((name) => [`${name}.${extension}`, entry]),
        ),
      },
    });

    const root = directories.app;
    assert.ok(root);

    const index = buildRepoIndex(
      [{ name: "app", path: root }],
      createJavascriptPack,
    );

    const expected = buildFactsMaps(index.snapshots);
    const resolve = NodeHandle.prototype.resolve;
    let methodResolutions = 0;

    test.mock.method(
      NodeHandle.prototype,
      "resolve",
      function (this: NodeHandle, project?: Project) {
        if (
          this.path.endsWith(`/shared.${extension}`) &&
          this.kind === SyntaxKind.MethodDeclaration
        )
          methodResolutions += 1;

        return resolve.call(this, project);
      },
    );

    const actual = await buildFactsMapsInParallel(
      index.snapshots,
      undefined,
      { jobs: 1 },
    );

    assertCatalogsEqual(actual, expected);
    assert.equal(methodResolutions, 1);
  });
}
