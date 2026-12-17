/** В карточке фабрики вызовы и использования результата учитываются раздельно. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  callMcp,
  withMcpFixture,
} from "../../../source-delivery/tests/mcp-fixture.ts";
import type { QuerySource } from "../../../types.ts";
import { indexSources } from "../returned-candidate-fixture.ts";
import { contextCard } from "./index.ts";
import { withSources } from "./usage-sources.ts";

function resultSources(extension: "js" | "ts") {
  return {
    [`lib.${extension}`]: `function save() {}
function remove() {}
export function foo(flag = true) {
  function r2() {}
  return { res: save, r2, r3: unknownFn, r4: flag ? save : remove };
}
export function outer(item) { return () => item; }`,
    [`page.${extension}x`]: `import { foo, outer } from "./lib";
export function Page() {
  const {
    res,
    r2,
    r3,
    r4
  } = foo();
  res();
  r2();
  <Component prop={r3} />;
  r4();
  const { res: again } = foo();
  again();
  const wrapped = outer(foo());
  wrapped();
  const indirect = wrapped;
  indirect();
  const passed = outer(foo);
  passed();
}`,
  };
}

function assertFactoryCard(text: string) {
  const [head] = text.split("[SOURCE]", 1);
  assert.ok(head);
  assert.match(head, /^fanIn=3 /m);
  assert.match(head, /^incoming 10 files=1$/m);
  assert.match(head, /call res · via save lib\.[jt]s:1:10/);
  assert.match(head, /call again · via save/);
  assert.match(head, /call r2\b/);
  assert.match(head, /read r3 · JSX prop/);
  assert.match(head, /call r4 · possible targets 2/);
  assert.doesNotMatch(head, /via r[234]|binding (?:res|again|r[234])/);
  assert.doesNotMatch(head, /call (?:wrapped|indirect|passed)/);
}

for (const extension of ["js", "ts"] as const) {
  it(`separates factory calls from result uses in context (${extension}x)`, () =>
    withSources(resultSources(extension), ([maps, sql]) => {
      assert.ok(maps && sql);
      const file = `lib.${extension}`;

      const incoming = (source: QuerySource, symbol: string) =>
        contextCard(source, { file, symbol, direction: "incoming" });

      const factory = incoming(maps, "foo");
      assertFactoryCard(factory);
      assert.equal(incoming(sql, "foo"), factory);
      const outer = incoming(maps, "outer");
      assert.equal(incoming(sql, "outer"), outer);
      assert.match(outer, /^fanIn=2 /m);
      assert.match(outer, /call wrapped/);
      assert.match(outer, /call indirect/);
      assert.match(outer, /call passed/);
      assert.doesNotMatch(outer, /via (?:wrapped|indirect|passed)/);

      const summary = contextCard(sql, { file });
      assert.equal(contextCard(maps, { file }), summary);
      assert.match(summary, /foo .*fanIn=3/);
      assert.match(summary, /outer .*fanIn=2/);
    }));
}

it("counts test calls without aliases of the result or unresolved wrappers", () =>
  withSources(
    {
      "factory.ts": "export function foo() { return () => 1; }",
      "consumer.test.ts": `import { foo } from "./factory";
const run = foo();
const again = run;
run();
again();
const unrelated = missing(foo());
unrelated();`,
    },
    ([maps, sql]) => {
      const request = {
        file: "factory.ts",
        symbol: "foo",
        direction: "incoming",
      } as const;

      const text = contextCard(maps, request);
      assert.equal(contextCard(sql, request), text);
      assert.match(text, /^fanIn=2 fanOut=0 testCall=2 /m);
      assert.match(text, /^ test 2 call$/m);
      assert.match(text, /call run$/m);
      assert.match(text, /call again$/m);
      assert.doesNotMatch(text, /call unrelated/);
    },
  ));

it("renders result uses identically through CLI and stdio", () =>
  withMcpFixture(
    resultSources("ts"),
    async ({ cli, connect }) => {
      const queries = [
        { file: "lib.ts", symbol: "foo", direction: "incoming" },
      ];

      const result = cli({ queries });
      assert.ifError(result.error);

      assert.equal(
        result.status,
        0,
        result.stderr,
      );

      assertFactoryCard(result.stdout);
      const client = await connect();

      const card = await callMcp(
        client,
        "context",
        { queries },
      );

      assert.equal(card.trim(), result.stdout.trim());
    },
    indexSources,
  ));
