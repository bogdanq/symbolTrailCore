import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { runCardTool } from "../../../dispatch.ts";
import { indexFromMaps } from "../../../load.ts";
import { fact, project } from "../fixture.ts";
import { repoHeaders } from "../repo-groups/fixture.ts";
import { setCardLimits } from "../shared/limits.ts";

function shapeFixture() {
  const graphs = ["one", "two"].map((repo) => ({
    ...project(
      Object.fromEntries(
        ["a.js", "b.js"].map((file) => [
          file,
          [
            fact(
              file,
              "call",
              "foo",
              1,
            ),
            fact(
              file,
              "call",
              "foo",
              2,
              { args: ["arg"] },
            ),
          ],
        ]),
      ),
    ),
    repo,
  }));

  return indexFromMaps(graphs, { root: "/fixture" });
}

function assertRootSummaries(text: string): void {
  const firstRepo = text.indexOf("\none\n");
  const summaries = [...text.matchAll(/^selection "foo\([^\n]+/gm)];

  assert.equal(
    summaries.length,
    2,
    text,
  );

  for (const summary of summaries) assert.ok(summary.index < firstRepo, text);

  for (const repo of ["one", "two"])
    assert.equal(
      repoHeaders(text, repo),
      1,
      text,
    );
}

it("shape keeps form-wide coverage above repository groups on overview and all pages", async () => {
  const index = shapeFixture();

  setCardLimits(index, { SHAPE_FORM_LINES: 3 });

  for (const more of [undefined, "all"]) {
    const text = await runCardTool(
      index,
      "shape",
      { queries: [{ name: "foo", ...(more ? { more } : {}) }] },
    );

    assertRootSummaries(text);
    assert.match(text, /^foo  8 calls · 4 files/);

    assert.match(
      text,
      new RegExp(
        `selection "foo\\(\\)" · total 4 · start 0 · shown ${more ? 4 : 3}`,
      ),
    );
  }
});

it("shape retains both repository identities and form totals across its address continuation", async () => {
  const index = shapeFixture();

  setCardLimits(index, { SHAPE_FORM_LINES: 3 });

  const first = await runCardTool(
    index,
    "shape",
    { queries: [{ name: "foo" }] },
  );

  const line = first.split("\n").find((row) => row.startsWith("page shape("));

  assert.ok(line, first);
  const call = parseMcpCall(line.slice(5));
  assert.ok(!("error" in call), line);

  const rest = await runCardTool(
    index,
    call.tool,
    call.args,
  );

  assert.equal(
    repoHeaders(rest, "two"),
    1,
    rest,
  );

  assert.doesNotMatch(rest, /^one$/m);
  assert.match(rest, /^foo  8 calls · 4 files/);

  assert.match(
    rest,
    /^selection "foo\(\)" · total 4 · start 3 · shown 1 · remaining 0 · complete$/m,
  );

  assert.match(
    rest,
    /^selection "foo\(arg\)" · total 4 · start 3 · shown 1 · remaining 0 · complete$/m,
  );

  assert.doesNotMatch(rest, /^page /m);
});
