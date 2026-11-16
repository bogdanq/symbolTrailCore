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

      const text = deadCard(src, { src: "." });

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

      const text = deadCard(src, { src: "." });

      assert.ok(text.includes("dead . 2"), text);
      assert.ok(text.includes("dead prod=2 test=1"), text);
      assert.match(text, /kinds file=1 export=0 import=0 decl=1/);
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

      const text = deadCard(src, { src: "." });

      assert.match(text, /b\.js\n[\s\S]*3 decl qux no-usages/);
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

      const text = deadCard(src, { src: "a.js" });

      assert.ok(text.includes(" a.js\n"), text);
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

      const text = deadCard(src, { src: "a.js" });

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

      setCardLimits(src, { DEAD_LIST: 4 });

      const text = deadCard(src, { src: "." });

      assert.equal(nextCount(text, "dead"), 0);
      assert.match(text, /kinds file=1 export=0 import=0 decl=3/);
      assert.ok(text.includes("n2"), text);
    });
  });

  describe("above limit", () => {
    it("truncated catalog with one next", () => {
      const src = deadDecls(4);

      setCardLimits(src, { DEAD_LIST: 3 });

      const text = deadCard(src, { src: "." });

      assert.equal(nextCount(text, "dead"), 1);
      assert.ok(text.includes('next dead({ src: ".", more: "page:'), text);
      assert.ok(text.includes("dead . 5"), text);
      assert.ok(text.includes("dead prod=5 test=0"), text);
    });

    it("manual more all starts from the beginning without a second next", () => {
      const src = deadDecls(4);

      setCardLimits(src, { DEAD_LIST: 3 });

      const text = deadCard(src, { src: ".", more: "all" });

      assert.equal(nextCount(text, "dead"), 0);
      assert.ok(text.includes("n3"), text);
      assert.equal(cardBuildCount(src), 1);

      ageCardCache(src, Date.now() - CARD_CACHE_TTL_MS - 1);
      deadCard(src, { src: ".", more: "all" });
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

      const text = deadCard(src, { src: ".", more: "a.js" });

      assert.equal(nextCount(text, "dead"), 0);
      assert.ok(text.includes("bar"), text);
      assert.ok(text.includes("baz"), text);
      assert.equal(text.includes("qux"), false);
    });
  });
});
