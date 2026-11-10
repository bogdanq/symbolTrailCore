import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { shapeCard } from "./shape/index.ts";
import { fact, nextCount, project, withFiles } from "./fixture.ts";
import { setCardLimits } from "./shared/limits.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import { file } from "../fixtures.ts";
import type { Fact } from "../../../code-index/fact-graph/index.ts";

function calls(fileId: string, lines: number[], extra: Partial<Fact> = {}) {
  return lines.map((line) =>
    fact(
      fileId,
      "call",
      "foo",
      line,
      {
        symbol: `${fileId}///foo/call${line}`,
        ...extra,
      },
    ),
  );
}

describe("shape", () => {
  describe("below limit", () => {
    it("full form, no next", () => {
      const src = project({ "a.js": calls("a.js", [1]) });

      setCardLimits(src, { SHAPE_FORM_LINES: 2 });

      const text = shapeCard(src, { name: "foo" });

      assert.equal(nextCount(text, "shape"), 0);
      assert.ok(text.includes("foo()"), text);
    });

    it("two calls in one file print the file once", () => {
      const src = project({
        "a.js": calls("a.js", [1, 2]),
        "b.js": calls("b.js", [3]),
      });

      const text = shapeCard(src, { name: "foo" });

      assert.ok(text.includes("a.js  2"), text);
      assert.ok(text.includes("b.js  1"), text);
      assert.equal(text.includes("a.js:1"), false);
    });

    it("the same snippet is one line", () => {
      const text = withFiles({ "a.js": "foo(); foo();\n" }, (root, abs) => {
        const src = project(
          {
            "a.js": {
              absPath: abs["a.js"],
              facts: [
                fact(
                  "a.js",
                  "call",
                  "foo",
                  1,
                  { symbol: "a.js///foo/call" },
                ),
                fact(
                  "a.js",
                  "call",
                  "foo",
                  1,
                  { symbol: "a.js///foo/call2" },
                ),
              ],
            },
          },
          root,
        );

        return shapeCard(src, { name: "foo" });
      });

      const hits = text
        .split("\n")
        .filter((line) => line.includes("foo(); foo()"));

      assert.equal(
        hits.length,
        1,
        text,
      );
    });

    it("a call that appears once stays on the line", () => {
      const text = withFiles({ "src/a.js": "foo()\nfoo(a)\n" }, (root, abs) => {
        const src = project(
          {
            "src/a.js": {
              absPath: abs["src/a.js"],
              facts: [
                ...calls("src/a.js", [1]),
                ...calls(
                  "src/a.js",
                  [2],
                  { args: ["a"] },
                ),
              ],
            },
          },
          root,
        );

        return shapeCard(src, { name: "foo" });
      });

      assert.ok(text.includes("1:1 call foo()  foo()"), text);
      assert.ok(text.includes("2:1 call foo(a)  foo(a)"), text);
    });

    it("argsCount 0 drops a call that passes a name", () => {
      const src = project({
        "a.js": [
          fact(
            "a.js",
            "call",
            "useEffect",
            1,
            { args: [] },
          ),
          fact(
            "a.js",
            "call",
            "useEffect",
            2,
          ),
          fact(
            "a.js",
            "call",
            "useEffect",
            3,
            {
              symbol: "a.js//useEffect/call3",
              args: ["fn"],
            },
          ),
        ],
      });

      const text = shapeCard(src, { name: "useEffect", argsCount: 0 });

      assert.ok(text.includes("2 calls"), text);
      assert.equal(text.includes("(fn)"), false);
    });
  });

  describe("at limit", () => {
    it("full form, no next", () => {
      const src = project({ "a.js": calls("a.js", [1, 2]) });

      setCardLimits(src, { SHAPE_FORM_LINES: 2 });

      const text = shapeCard(src, { name: "foo" });

      assert.equal(nextCount(text, "shape"), 0);
      assert.ok(text.includes("1"), text);
      assert.ok(text.includes("2"), text);
    });
  });

  describe("above limit", () => {
    it("truncated form with one next", () => {
      const src = project({
        "a.js": calls("a.js", [1, 2, 3]),
        "b.js": [
          fact(
            "b.js",
            "call",
            "foo",
            4,
            { args: ["a"] },
          ),
        ],
      });

      setCardLimits(src, { SHAPE_FORM_LINES: 2 });

      const text = shapeCard(src, { name: "foo" });

      assert.equal(nextCount(text, "shape"), 1);
      assert.ok(text.includes("foo()  3"), text);
      assert.ok(text.includes("foo(a)  1"), text);
      assert.ok(text.includes('next shape({ name: "foo", more: "page:'), text);
      assert.equal(text.includes("\n  3"), false);
    });

    it("more all returns every form, no second next", () => {
      const src = project({
        "a.js": calls("a.js", [1, 2, 3]),
        "b.js": [
          fact(
            "b.js",
            "call",
            "foo",
            4,
            { args: ["a"] },
          ),
        ],
      });

      setCardLimits(src, { SHAPE_FORM_LINES: 2 });

      const text = shapeCard(src, { name: "foo", more: "all" });

      assert.equal(nextCount(text, "shape"), 0);
      assert.ok(text.includes("foo(a)"), text);
      assert.ok(text.includes("3"), text);
    });

    it("more form returns that form only", () => {
      const src = project({
        "a.js": calls("a.js", [1, 2, 3]),
        "c.js": [
          fact(
            "c.js",
            "call",
            "foo",
            4,
            { args: ["a"] },
          ),
        ],
      });

      setCardLimits(src, { SHAPE_FORM_LINES: 2 });

      const text = shapeCard(src, { name: "foo", more: "foo()" });

      assert.equal(nextCount(text, "shape"), 0);
      assert.ok(text.includes("a.js"), text);
      assert.equal(text.includes("c.js"), false);
      assert.ok(text.includes("3"), text);
    });
  });

  describe("form", () => {
    it("selects that call shape and drops the other", () => {
      const src = project({
        "a.js": calls("a.js", [1, 2]),
        "c.js": [
          fact(
            "c.js",
            "call",
            "foo",
            4,
            { args: ["a"] },
          ),
        ],
      });

      const text = shapeCard(src, { name: "foo", form: "foo(a)" });

      assert.ok(text.includes("1 calls"), text);
      assert.ok(text.includes("form foo(a)"), text);
      assert.ok(text.includes("c.js"), text);
      assert.ok(text.includes("call foo(a)"), text);
      assert.equal(text.includes("a.js"), false);
    });

    it("unknown form is an empty card", () => {
      const src = project({
        "a.js": calls("a.js", [1]),
      });

      const text = shapeCard(src, { name: "foo", form: "foo(a)" });

      assert.ok(text.includes("0 calls"), text);
      assert.ok(text.includes("form foo(a)"), text);
      assert.equal(text.includes("a.js"), false);
      assert.equal(text.includes("foo()"), false);
    });

    it("next keeps the form", () => {
      const src = project({
        "a.js": calls("a.js", [1, 2, 3]),
        "c.js": [
          fact(
            "c.js",
            "call",
            "foo",
            4,
            { args: ["a"] },
          ),
        ],
      });

      setCardLimits(src, { SHAPE_FORM_LINES: 2 });

      const text = shapeCard(src, { name: "foo", form: "foo()" });

      assert.ok(text.includes("3 calls"), text);
      assert.equal(text.includes("c.js"), false);

      assert.ok(
        text.includes('next shape({ name: "foo", form: "foo()", more: "page:'),
        text,
      );
    });
  });

  describe("snapshot", () => {
    it("prints the snapshot name once above the file", () => {
      const web = graphFromMaps(
        { "a.js": file("a.js") },
        { "a.js": { facts: calls("a.js", [1, 2]) } },
        { root: "/web" },
        { repo: "web" },
      );

      const text = shapeCard(indexFromMaps([web], { root: "/proj" }), {
        name: "foo",
      });

      assert.ok(text.includes("web"), text);

      assert.equal(
        text.split("web").length,
        2,
        text,
      );
    });
  });
});
