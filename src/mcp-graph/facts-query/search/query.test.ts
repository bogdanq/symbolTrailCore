import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { graphQuery, searchQuery, resolvePointsQuery } from "../index.ts";
import { graphFromMaps, indexFromMaps } from "../../load";
import { file, sample, sampleTestTag } from "../fixtures.ts";

describe("search", () => {
  it("lists decl and call hits", () => {
    const env = searchQuery(sample(), { name: "foo" });
    assert.equal(env.error, undefined);
    assert.ok(!("index" in env));
    assert.ok(
      env.hits.some((h) => h.role === "decl" && h.file === "a.js" && h.line === 1),
    );
    assert.ok(
      env.hits.some((h) => h.role === "call" && h.file === "b.js" && h.line === 4),
    );
    assert.ok(env.hits.every((h) => h.name === "foo" && h.symbol));
  });

  it("named import is role import from file-map, not a decl", () => {
    const env = searchQuery(sample(), { name: "foo" });
    const hit = env.hits.find((h) => h.role === "import");
    assert.equal(hit?.file, "b.js");
    assert.equal(hit?.name, "foo");
    assert.equal(hit?.line, 1);
    assert.ok(!env.hits.some((h) => h.role === "import" && h.file === "a.js"));
    assert.ok(env.hits.some((h) => h.role === "decl" && h.file === "a.js"));
  });

  it("empty name errors; unknown name is why no-name", () => {
    assert.equal(searchQuery(sample(), { name: "   " }).error, "Укажи name");
    const env = searchQuery(sample(), { name: "no_such" });
    assert.equal(env.error, undefined);
    assert.deepEqual(env.hits, []);
    assert.equal(env.why?.reason, "no-name");
  });

  it("name search includes test-file hits", async () => {
    const g = await sampleTestTag();
    const env = searchQuery(g, { name: "foo" });
    assert.ok(env.hits.some((h) => h.file === "a.js" && h.role === "decl"));
    assert.ok(env.hits.some((h) => h.file === "b.js"));
    assert.ok(
      env.hits.some(
        (h) => h.file === "a.test.js" && (h.role === "call" || h.role === "import"),
      ),
    );
    const qHidden = await resolvePointsQuery(g, { q: "reject empty" });
    assert.ok(qHidden.hits.some((h) => h.file === "a.js"));
    assert.ok(qHidden.hits.every((h) => h.file !== "a.test.js"));
    const qShown = await resolvePointsQuery(g, { q: "reject empty", include: ["test"] });
    assert.ok(qShown.hits.some((h) => h.file === "a.test.js"));
  });

  it("name search keeps an unbound call and every snapshot without repo", () => {
    const meta = {
      root: "/ui",
      roots: [
        { name: "ui", path: "/ui" },
        { name: "web", path: "/web" },
      ],
    };
    const ui = graphFromMaps(
      {
        "a.js": file("a.js", { absPath: "/ui/a.js" }),
        "a.test.js": file("a.test.js", { absPath: "/ui/a.test.js", tag: "test" }),
      },
      {
        "a.js": {
          facts: [{ role: "call", name: "foo", symbol: "a.js///foo/call", line: 1 }],
        },
        "a.test.js": {
          facts: [{ role: "call", name: "foo", symbol: "a.test.js///foo/call", line: 2 }],
        },
      },
      meta,
      { repo: "ui" },
    );
    const web = graphFromMaps(
      {
        "b.js": file("b.js", { absPath: "/web/b.js" }),
      },
      {
        "b.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "b.js///foo/call",
              line: 3,
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
          ],
        },
      },
      meta,
      { repo: "web" },
    );
    const env = searchQuery(indexFromMaps([ui, web], meta), { name: "foo" });
    assert.ok(
      env.hits.some(
        (h) => h.repo === "ui" && h.file === "a.js" && h.line === 1 && h.role === "call",
      ),
    );
    assert.ok(
      env.hits.some(
        (h) => h.repo === "ui" && h.file === "a.test.js" && h.role === "call",
      ),
    );
    assert.ok(
      env.hits.some((h) => h.repo === "web" && h.file === "b.js" && h.role === "call"),
    );
    const uiOnly = searchQuery(indexFromMaps([ui, web], meta), {
      name: "foo",
      repo: "ui",
    });
    assert.ok(uiOnly.hits.every((h) => h.repo === "ui"));
    assert.ok(!uiOnly.hits.some((h) => h.repo === "web"));
  });

  it("search import hit uses InEdge.line and snippet", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "facts-import-"));
    try {
      const aPath = path.join(root, "a.js");
      const bPath = path.join(root, "b.js");
      fs.writeFileSync(aPath, "export function foo() {}\n");
      fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');
      const g = graphFromMaps(
        {
          "a.js": file("a.js", {
            absPath: aPath,
            exports: { foo: { file: "a.js", line: 1 } },
            in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 1 }],
          }),
          "b.js": file("b.js", {
            absPath: bPath,
            out: [{ to: "a.js", kind: "import", specifiers: ["foo"], line: 1 }],
          }),
        },
        {
          "a.js": {
            facts: [
              {
                role: "decl",
                name: "foo",
                symbol: "a.js///foo/function",
                line: 1,
                declKind: "function",
              },
            ],
          },
          "b.js": {
            facts: [
              {
                role: "call",
                name: "foo",
                symbol: "b.js///foo/call",
                line: 2,
                origin: { file: "a.js", symbol: "a.js///foo/function" },
              },
            ],
          },
        },
        { root },
      );
      const found = searchQuery(g, { name: "foo", include: ["snippet"] });
      const hit = found.hits.find((h) => h.role === "import");
      assert.equal(hit?.file, "b.js");
      assert.equal(hit?.line, 1);
      assert.equal(hit?.snippet, 'import { foo } from "./a.js";');
      const env = graphQuery(g, { file: "a.js", view: "import", include: ["snippet"] });
      assert.equal(env.sites[0]?.line, 1);
      assert.equal(env.sites[0]?.snippet, 'import { foo } from "./a.js";');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
