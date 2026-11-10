import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Fact } from "../../../code-index/fact-graph/index";
import { graphFromMaps } from "../../load";
import { searchCallsQuery } from "../index.ts";
import { file } from "../fixtures.ts";

function call(name: string, line: number, extra: Partial<Fact> = {}): Fact {
  return {
    role: "call",
    name,
    symbol: `x/${name}/${line}/call`,
    line,
    ...extra,
  };
}

function useEffectGraph() {
  return graphFromMaps(
    {
      "a.js": file("a.js"),
      "b.js": file("b.js"),
    },
    {
      "a.js": {
        facts: [
          // useEffect(() => {}, []) — литерал [] в args не входит
          call(
            "useEffect",
            1,
            { args: [] },
          ),
          call("useEffect", 2),
          call(
            "useEffect",
            3,
            { args: ["fn"] },
          ),
          {
            role: "decl",
            name: "useEffect",
            symbol: "a.js///useEffect/function",
            line: 4,
            declKind: "function",
          },
          call("foo", 5),
        ],
      },
      "b.js": {
        facts: [
          call(
            "useEffect",
            1,
            { args: ["fn"], object: "React", isNew: true },
          ),
          call("useEffect", 2),
        ],
      },
    },
    { root: "/proj" },
  );
}

describe("search_calls", () => {
  it("argsCount 0 matches useEffect with empty or missing args, not args fn", () => {
    const g = useEffectGraph();

    const env = searchCallsQuery(g, {
      name: "useEffect",
      argsCount: 0,
      format: "page",
    });

    assert.deepEqual(
      env.sites.map((s) => `${s.file}:${s.line}`),
      ["a.js:1", "a.js:2", "b.js:2"],
    );

    assert.ok(
      env.sites.every((s) => s.role === "call" && s.name === "useEffect"),
    );

    assert.ok(env.sites.every((s) => (s.args ?? []).length === 0));

    const one = searchCallsQuery(g, {
      name: "useEffect",
      argsCount: 1,
      format: "page",
    });

    assert.deepEqual(
      one.sites.map((s) => `${s.file}:${s.line}`),
      ["a.js:3", "b.js:1"],
    );

    assert.ok(
      one.sites.every((s) => s.args?.length === 1 && s.args[0] === "fn"),
    );
  });

  it("format summary returns total and file counts and empty sites", () => {
    const env = searchCallsQuery(useEffectGraph(), {
      name: "useEffect",
      argsCount: 0,
    });

    assert.equal(env.total, 3);
    assert.equal(env.sites.length, 0);

    assert.deepEqual(env.byFile, [
      { file: "a.js", count: 2, calls: 2 },
      { file: "b.js", count: 1, calls: 1 },
    ]);
  });

  it("format page returns sites; more than 40 sets truncated and the next cursor", () => {
    const facts: Fact[] = [];

    for (let i = 0; i < 41; i++)
      facts.push(
        call(
          "foo",
          i + 1,
          { args: [] },
        ),
      );

    const g = graphFromMaps(
      { "a.js": file("a.js") },
      { "a.js": { facts } },
      { root: "/proj" },
    );

    const page = searchCallsQuery(g, { name: "foo", format: "page" });
    assert.equal(page.sites.length, 40);
    assert.equal(page.sites[0]?.name, "foo");
    assert.equal(page.sites[0]?.role, "call");
    assert.equal(page.truncated, true);
    assert.equal(page.cursor, 40);

    const next = searchCallsQuery(g, {
      name: "foo",
      format: "page",
      cursor: page.cursor,
    });

    assert.equal(next.sites.length, 1);
    assert.equal(next.sites[0]?.line, 41);
    assert.equal(next.truncated, undefined);
    assert.equal(next.cursor, undefined);
  });

  it("object, isNew, and file match the recorded call fields", () => {
    const g = useEffectGraph();

    const obj = searchCallsQuery(g, {
      name: "useEffect",
      object: "React",
      format: "page",
    });

    assert.equal(obj.sites.length, 1);
    assert.equal(obj.sites[0]?.file, "b.js");
    assert.equal(obj.sites[0]?.object, "React");
    assert.equal(obj.sites[0]?.isNew, true);

    const notNew = searchCallsQuery(g, {
      name: "useEffect",
      isNew: false,
      format: "page",
    });

    assert.ok(notNew.sites.every((s) => s.isNew !== true));

    const onlyB = searchCallsQuery(g, {
      name: "useEffect",
      file: "b.js",
      format: "page",
    });

    assert.deepEqual(
      onlyB.sites.map((s) => s.line),
      [1, 2],
    );

    assert.ok(onlyB.sites.every((s) => s.file === "b.js"));
  });

  it("page limit 5 is not the default cap of 40; summary ignores limit and exclude", () => {
    const facts: Fact[] = [];

    for (let i = 0; i < 8; i++) facts.push(call("foo", i + 1));

    const g = graphFromMaps(
      { "a.js": file("a.js") },
      { "a.js": { facts } },
      { root: "/proj" },
    );

    const summary = searchCallsQuery(g, {
      name: "foo",
      limit: 5,
      exclude: ["binding", "type"],
    });

    assert.equal(summary.total, 8);
    assert.equal(summary.sites.length, 0);
    assert.equal(summary.cursor, undefined);
    const page = searchCallsQuery(g, { name: "foo", format: "page", limit: 5 });
    assert.equal(page.sites.length, 5);
    assert.notEqual(page.sites.length, 40);
    assert.equal(page.truncated, true);
    assert.equal(page.cursor, 5);
    assert.equal(page.sites[0]?.role, "call");

    const compact = searchCallsQuery(g, {
      name: "foo",
      format: "compact",
      limit: 5,
    });

    const row = compact.sites[0] as unknown as Record<string, unknown>;
    assert.deepEqual(Object.keys(row).sort(), ["f", "l", "r"]);
    assert.equal(row.f, "a.js");
    assert.equal(row.r, "call");
    assert.equal(compact.cursor, 5);
  });
});
