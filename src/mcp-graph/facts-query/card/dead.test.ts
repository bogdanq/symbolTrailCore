import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deadCard } from "./dead/index.ts";
import { decl, fact, nextCount, project } from "./fixture.ts";
import { setCardLimits } from "./shared/limits.ts";
import {
  ageCardCache,
  CARD_CACHE_TTL_MS,
  cardBuildCount,
} from "../model-cache.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import { file } from "../fixtures.ts";

function deadDecls(n: number) {
  return project({
    "a.js": Array.from({ length: n }, (_, i) =>
      decl(
        "a.js",
        `n${i}`,
        i + 1,
      ),
    ),
  });
}

describe("dead", () => {
  describe("below limit", () => {
    it("full catalog, no next", () => {
      const src = deadDecls(2);

      setCardLimits(src, { DEAD_LIST: 3 });

      const text = deadCard(src, {});

      assert.equal(nextCount(text, "dead"), 0);
      assert.ok(text.includes("n0"), text);
      assert.ok(text.includes("n1"), text);
    });

    it("dead count equals prod and test decls stay out", () => {
      const src = project({
        "a.js": [
          decl(
            "a.js",
            "bar",
            4,
          ),
        ],
        "a.test.js": {
          tag: "test",
          facts: [
            decl(
              "a.test.js",
              "qux",
              2,
            ),
          ],
        },
      });

      const text = deadCard(src, {});

      assert.ok(text.includes("dead  1"), text);
      assert.ok(text.includes("dead prod 1 · test 1"), text);
      assert.ok(text.includes("bar"), text);

      assert.equal(
        text.includes("qux"),
        false,
        text,
      );
    });

    it("one decl is a single site", () => {
      const src = project({
        "b.js": [
          decl(
            "b.js",
            "qux",
            3,
            { signature: "function qux() {}" },
          ),
        ],
      });

      const text = deadCard(src, {});

      assert.match(text, /b\.js:3 decl qux/);
    });

    it("several decls hoist the role and keep each name", () => {
      const src = project({
        "a.js": [
          decl(
            "a.js",
            "bar",
            4,
          ),
          decl(
            "a.js",
            "baz",
            6,
          ),
        ],
      });

      const text = deadCard(src, { file: "a.js" });

      assert.ok(text.includes("  a.js\n"), text);
      assert.ok(text.includes("decl"), text);
      assert.ok(text.includes("4 bar"), text);
      assert.ok(text.includes("6 baz"), text);
      assert.equal(text.includes("a.js:4"), false);
    });

    it("a local decl is in the catalog", () => {
      const foo = "a.js///foo/function";

      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
            decl(
              "a.js",
              "bar",
              4,
            ),
          ],
          exports: ["foo"],
        },
        "b.js": [
          fact(
            "b.js",
            "call",
            "foo",
            2,
            { origin: { file: "a.js", symbol: foo } },
          ),
        ],
      });

      const text = deadCard(src, { file: "a.js" });

      assert.ok(text.includes("bar"), text);

      assert.equal(
        text.includes("foo"),
        false,
        text,
      );
    });
  });

  describe("at limit", () => {
    it("full catalog, no next", () => {
      const src = deadDecls(3);

      setCardLimits(src, { DEAD_LIST: 3 });

      const text = deadCard(src, {});

      assert.equal(nextCount(text, "dead"), 0);
      assert.ok(text.includes("n2"), text);
    });
  });

  describe("above limit", () => {
    it("truncated catalog with one next", () => {
      const src = deadDecls(4);

      setCardLimits(src, { DEAD_LIST: 3 });

      const text = deadCard(src, {});

      assert.equal(nextCount(text, "dead"), 1);
      assert.ok(text.includes('next dead({ more: "page:'), text);
      assert.ok(text.includes("dead  4"), text);
      assert.ok(text.includes("dead prod 4 · test 0"), text);
    });

    it("manual more all starts from the beginning without a second next", () => {
      const src = deadDecls(4);

      setCardLimits(src, { DEAD_LIST: 3 });

      const text = deadCard(src, { more: "all" });

      assert.equal(nextCount(text, "dead"), 0);
      assert.ok(text.includes("n3"), text);
      assert.equal(cardBuildCount(src), 1);

      ageCardCache(src, Date.now() - CARD_CACHE_TTL_MS - 1);
      deadCard(src, { more: "all" });
      assert.equal(cardBuildCount(src), 2);
    });

    it("more file returns that file only", () => {
      const src = project({
        "a.js": [
          decl(
            "a.js",
            "bar",
            1,
          ),
          decl(
            "a.js",
            "baz",
            2,
          ),
        ],
        "b.js": [
          decl(
            "b.js",
            "qux",
            3,
          ),
        ],
      });

      setCardLimits(src, { DEAD_LIST: 1 });

      const text = deadCard(src, { more: "a.js" });

      assert.equal(nextCount(text, "dead"), 0);
      assert.ok(text.includes("bar"), text);
      assert.ok(text.includes("baz"), text);
      assert.equal(text.includes("qux"), false);
    });
  });

  describe("symbol", () => {
    const foo = "a.js///foo/function";
    const origin = { file: "a.js", symbol: foo };

    function called(lines: number[]) {
      return project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
          ],
          exports: ["foo"],
        },
        "b.js": lines.map((line) =>
          fact(
            "b.js",
            "call",
            "foo",
            line,
            { symbol: `b.js///foo/call${line}`, origin },
          ),
        ),
      });
    }

    it("below the limit lists every place", () => {
      const src = called([2, 3]);

      setCardLimits(src, { DEAD_LIST: 3 });

      const text = deadCard(src, { file: "a.js", symbol: "foo" });

      assert.equal(nextCount(text, "dead"), 0);
      assert.ok(text.includes("live"), text);
      assert.ok(text.includes("2"), text);
      assert.ok(text.includes("3"), text);
    });

    it("at the limit has no next", () => {
      const src = called([2, 3, 4]);

      setCardLimits(src, { DEAD_LIST: 3 });

      const text = deadCard(src, { file: "a.js", symbol: "foo" });

      assert.equal(nextCount(text, "dead"), 0);
    });

    it("above the limit has one next", () => {
      const src = called([2, 3, 4, 5]);

      setCardLimits(src, { DEAD_LIST: 3 });

      const text = deadCard(src, { file: "a.js", symbol: "foo" });

      assert.equal(nextCount(text, "dead"), 1);

      assert.ok(
        text.includes('next dead({ file: "a.js", symbol: "foo", more: "page:'),
        text,
      );
    });

    it("more all returns every place", () => {
      const src = called([2, 3, 4, 5]);

      setCardLimits(src, { DEAD_LIST: 3 });

      const text = deadCard(src, { file: "a.js", symbol: "foo", more: "all" });

      assert.equal(nextCount(text, "dead"), 0);
      assert.ok(text.includes("5"), text);
    });

    it("more file returns that file only", () => {
      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
          ],
          exports: ["foo"],
        },
        "b.js": [
          fact(
            "b.js",
            "call",
            "foo",
            2,
            { origin },
          ),
        ],
        "c.js": [
          fact(
            "c.js",
            "call",
            "foo",
            8,
            { origin },
          ),
        ],
      });

      setCardLimits(src, { DEAD_LIST: 1 });

      const text = deadCard(src, { file: "a.js", symbol: "foo", more: "b.js" });

      assert.equal(nextCount(text, "dead"), 0);
      assert.ok(text.includes("b.js"), text);
      assert.equal(text.includes("c.js"), false);
    });

    it("test places omit call on the leaves", () => {
      const bar = "a.test.js///bar/function";

      const src = project({
        "a.js": {
          facts: [
            decl(
              "a.js",
              "foo",
              1,
              { symbol: foo },
            ),
          ],
          exports: ["foo"],
        },
        "a.test.js": {
          tag: "test",
          facts: [
            decl(
              "a.test.js",
              "bar",
              1,
              { symbol: bar },
            ),
            fact(
              "a.test.js",
              "call",
              "foo",
              5,
              {
                symbol: "a.test.js///foo/call5",
                parent: bar,
                origin,
                likely: "imported",
              },
            ),
            fact(
              "a.test.js",
              "call",
              "foo",
              6,
              {
                symbol: "a.test.js///foo/call6",
                parent: bar,
                origin,
                likely: "imported",
              },
            ),
            fact(
              "a.test.js",
              "ref",
              "foo",
              7,
              { origin },
            ),
          ],
        },
      });

      const text = deadCard(src, { file: "a.js", symbol: "foo" });
      const at = text.indexOf("\ntest  2 call\n");

      assert.ok(at > 0, text);

      const body = text.slice(at);

      const leaves = body.split("\n").filter((row) => /^\s+\d/.test(row));

      assert.ok(body.includes("bar:1  likely imported"), text);
      assert.ok(leaves.length >= 2, text);

      for (const row of leaves)
        assert.equal(
          row.includes("call"),
          false,
          text,
        );
    });

    it("resolves a file from the second snapshot", () => {
      const first = graphFromMaps(
        { "x.js": file("x.js") },
        { "x.js": { facts: [] } },
        { root: "/r1" },
        { repo: "one" },
      );

      const second = graphFromMaps(
        { "a.js": file("a.js") },
        {
          "a.js": {
            facts: [
              decl(
                "a.js",
                "bar",
                1,
              ),
            ],
          },
        },
        { root: "/r2" },
        { repo: "two" },
      );

      const text = deadCard(indexFromMaps([first, second], { root: "/proj" }), {
        file: "a.js",
      });

      assert.ok(text.includes("bar"), text);
      assert.equal(text.includes("Файл не найден"), false);
    });
  });
});
