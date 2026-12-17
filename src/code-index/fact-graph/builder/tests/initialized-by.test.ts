import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { buildRepoIndex } from "../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMapsInParallel } from "../../../run/resolve/resolve.ts";
import {
  PARALLEL,
  assertCatalogsEqual,
  fixtureRepos,
} from "../../../run/resolve/tests/resolve-fixture.ts";
import { buildFactsMap, buildFactsMaps } from "../build.ts";

for (const extension of ["js", "ts"]) {
  it(`links each declared binding to the outer initializer call (${extension})`, () => {
    const file = `input.${extension}`;

    const code = `function foo() {
  return { res: 1, r2: 2, r3: { leaf: 3 }, r4: [4, 5] };
}
function wrap(value = 0) { return value; }
const factory = { make() { return [1, 2]; } };
const whole = foo(), untouched = 1;
const { res } = foo();
const {
  res: renamed,
  r2 = wrap(),
  r3: { leaf },
  r4: [first, ...rest],
  ...others
} = foo();
const [item] = factory.make();
const wrapped = wrap(foo().res);
async function load(callback${extension === "ts" ? ": () => number" : ""}) {
  const { res: awaited } = await (${extension === "ts" ? "foo()! as { res: number }" : "foo()"});
  const indirect = callback();
}
const copy = whole;
const property = foo().res;
const unknown = missing(foo());
const sequence = (foo(), wrap());
const nested = [foo()];
const deferred = () => foo();`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const group = buildFactsMap(fileMap)[file];
      assert.ok(group);

      const links = group.facts.filter((fact) => fact.initializedBy != null);

      for (const link of links) {
        assert.equal(link.role, "decl");
        assert.equal(link.declKind, "variable");
        assert.equal(link.initializedByRepo, undefined);
      }

      const foo = `${file}///foo/function`;

      assert.deepEqual(
        links.map((fact) => [fact.name, fact.initializedBy]),
        [
          ["whole", foo],
          ["res", foo],
          ["renamed", foo],
          ["r2", foo],
          ["leaf", foo],
          ["first", foo],
          ["rest", foo],
          ["others", foo],
          ["item", `${file}///make/method`],
          ["wrapped", `${file}///wrap/function`],
          ["awaited", foo],
        ],
      );
    });
  });

  it(`isolates shadowed bindings and unresolved initializers (${extension})`, () => {
    const file = `input.${extension}`;

    const code = `function foo() { return { a: 1, b: 2 }; }
function bar() { return { a: 3, b: 4 }; }
const { a, b } = foo();
{
  const { a, b } = missing(foo());
}
{
  const { a, b } = bar();
}`;

    withFixture({ [file]: code }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const group = buildFactsMap(fileMap)[file];
      assert.ok(group);

      const bindings = group.facts.filter(
        (fact) =>
          fact.role === "decl" && !fact.parent && fact.declKind === "variable",
      );

      const foo = `${file}///foo/function`;
      const bar = `${file}///bar/function`;

      assert.deepEqual(
        bindings.map((fact) => fact.initializedBy),
        [foo, foo, undefined, undefined, bar, bar],
      );
    });
  });
}

it("keeps local and imported initializers distinct across worker patches", async (test) => {
  const roots = fixtureRepos(test, {
    lib: {
      "package.json": '{"name":"@x/lib"}',
      "index.ts": "export function foo() { return { value: 1 }; }",
    },
    app: {
      "index.ts": `import { foo as make } from "@x/lib";
function foo() { return 2; }
const local = foo();
const { value: external } = make();`,
    },
  });

  const { snapshots } = buildRepoIndex(
    Object.entries(roots).map(([name, path]) => ({ name, path })),
    createJavascriptPack,
  );

  const serial = buildFactsMaps(snapshots);

  const parallel = await buildFactsMapsInParallel(
    snapshots,
    undefined,
    PARALLEL,
  );

  assertCatalogsEqual(parallel, serial);

  const group = parallel.app?.["index.ts"];
  assert.ok(group);

  const links = group.facts.filter((fact) => fact.initializedBy != null);

  assert.deepEqual(
    links.map((fact) => [
      fact.name,
      fact.initializedBy,
      fact.initializedByRepo,
    ]),
    [
      ["local", "index.ts///foo/function", undefined],
      ["external", "index.ts///foo/function", "lib"],
    ],
  );
});
