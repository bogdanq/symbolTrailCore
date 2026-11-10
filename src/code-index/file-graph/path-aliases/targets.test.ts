import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { mapAliasTargets, parseJsonc } from "../path-aliases.ts";

it("prefers the longest pattern and preserves target order without duplicates", () => {
  const result = mapAliasTargets(
    "@/feature/item.test",
    {
      baseUrl: "/project",
      paths: {
        "@/*": ["fallback/*"],
        "@/feature/*.test": ["first/*", "second/*", "first/*"],
      },
      allowFallback: false,
    },
    "/project",
  );

  assert.deepEqual(result, [
    path.resolve("/project/first/item"),
    path.resolve("/project/second/item"),
  ]);
});

it("keeps configured src targets and disables implicit fallback", () => {
  const aliases = {
    baseUrl: "/project",
    paths: { "@/known/*": ["src/*"] },
    allowFallback: false,
  };

  assert.deepEqual(
    mapAliasTargets(
      "@/known/item",
      aliases,
      "/project",
    ),
    [path.resolve("/project/src/item")],
  );

  assert.deepEqual(
    mapAliasTargets(
      "@/unknown",
      aliases,
      "/project",
    ),
    [],
  );
});

it("rejects malformed configuration text instead of returning an empty config", () => {
  assert.throws(() => parseJsonc('{"compilerOptions":'));
});
