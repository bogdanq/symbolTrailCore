import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { graphQuery, resolvePointsQuery, searchQuery } from "./index.ts";
import { graphFromMaps, indexFromMaps } from "../load";
import { parseQuery, splitSemanticQuery } from "../parse-query";
import { chunk, file, sample } from "./fixtures.ts";

describe("mcp federation", () => {
  const rootsMeta = {
    root: "/ui",
    roots: [
      {
        name: "ui",
        path: "/ui",
        pkg: "@x/ui",
        out: [{ to: "web", kind: "import" as const, n: 1 }],
      },
      { name: "web", path: "/web" },
    ],
  };

  function federatedDecls() {
    const ui = graphFromMaps(
      {
        "index.ts": file("index.ts", {
          absPath: "/ui/index.ts",
          exports: { foo: { file: "index.ts", line: 1 } },
        }),
      },
      {
        "index.ts": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "index.ts///foo/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
      },
      rootsMeta,
      { repo: "ui" },
    );
    const web = graphFromMaps(
      {
        "index.ts": file("index.ts", {
          absPath: "/web/index.ts",
          exports: { foo: { file: "index.ts", line: 1 } },
        }),
      },
      {
        "index.ts": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "index.ts///foo/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
      },
      rootsMeta,
      { repo: "web" },
    );
    return indexFromMaps([ui, web], rootsMeta);
  }

  function federatedCross() {
    const ui = graphFromMaps(
      {
        "index.ts": file("index.ts", {
          absPath: "/ui/index.ts",
          exports: { foo: { file: "index.ts", line: 1 } },
          in: [
            { from: "b.ts", kind: "import", specifiers: ["foo"], line: 1, repo: "web" },
          ],
        }),
      },
      {
        "index.ts": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "index.ts///foo/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
      },
      rootsMeta,
      { repo: "ui" },
    );
    const web = graphFromMaps(
      {
        "index.ts": file("index.ts", {
          absPath: "/web/index.ts",
          exports: { foo: { file: "index.ts", line: 1 } },
        }),
        "b.ts": file("b.ts", {
          absPath: "/web/b.ts",
          out: [
            { to: "index.ts", kind: "import", specifiers: ["foo"], line: 1, repo: "ui" },
          ],
        }),
      },
      {
        "index.ts": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "index.ts///foo/function",
              line: 1,
              declKind: "function",
            },
            {
              role: "call",
              name: "foo",
              symbol: "index.ts///foo/call",
              line: 2,
              origin: { file: "index.ts", symbol: "index.ts///foo/function" },
            },
          ],
        },
        "b.ts": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "b.ts///foo/call",
              line: 2,
              origin: { file: "index.ts", symbol: "index.ts///foo/function", repo: "ui" },
              likely: "imported",
            },
          ],
        },
      },
      rootsMeta,
      { repo: "web" },
    );
    return indexFromMaps([ui, web], rootsMeta);
  }

  it("search name foo returns two hits each with repo", async () => {
    const env = searchQuery(federatedDecls(), { name: "foo" });
    assert.equal(env.count, 2);
    assert.equal(env.hits.length, 2);
    assert.ok(env.hits.every((h) => h.repo === "ui" || h.repo === "web"));
    assert.ok(
      env.hits.some((h) => h.repo === "ui" && h.file === "index.ts" && h.role === "decl"),
    );
    assert.ok(
      env.hits.some(
        (h) => h.repo === "web" && h.file === "index.ts" && h.role === "decl",
      ),
    );
  });

  it("graph repo ui file index.ts symbol foo sees web call/import not web homonym", async () => {
    const env = graphQuery(federatedCross(), {
      repo: "ui",
      file: "index.ts",
      symbol: "foo",
    });
    assert.equal(env.error, undefined);
    assert.equal(env.of?.file, "index.ts");
    assert.equal(env.of?.repo, "ui");
    assert.ok(
      env.sites.some(
        (s) =>
          s.file === "b.ts" &&
          s.role === "call" &&
          s.repo === "web" &&
          s.origin?.repo === "ui",
      ),
    );
    assert.ok(
      env.sites.some((s) => s.file === "b.ts" && s.role === "import" && s.repo === "web"),
    );
    assert.ok(
      !env.sites.some(
        (s) => s.file === "index.ts" && s.repo === "web" && s.role === "call",
      ),
    );
  });

  it("graph file index.ts symbol foo without repo returns why + hits", async () => {
    const env = graphQuery(federatedDecls(), { file: "index.ts", symbol: "foo" });
    assert.ok(env.why);
    assert.ok((env.hits ?? []).length >= 2);
    assert.ok(env.hits?.some((h) => h.repo === "ui" && h.file === "index.ts"));
    assert.ok(env.hits?.some((h) => h.repo === "web" && h.file === "index.ts"));
    assert.equal(env.sites.length, 0);
  });

  it("search repo web sees import in b.ts; repo ui does not", async () => {
    const cross = federatedCross();
    const ui = searchQuery(cross, { name: "foo", repo: "ui" });
    assert.ok(ui.hits.every((h) => h.repo === "ui"));
    assert.ok(!ui.hits.some((h) => h.role === "import"));
    const web = searchQuery(cross, { name: "foo", repo: "web" });
    assert.ok(web.hits.every((h) => h.repo === "web"));
    assert.ok(
      web.hits.some((h) => h.file === "b.ts" && h.role === "import" && h.repo === "web"),
    );
    const all = searchQuery(cross, { name: "foo" });
    assert.ok(
      all.hits.some((h) => h.file === "b.ts" && h.role === "import" && h.repo === "web"),
    );
    const byFile = searchQuery(cross, { name: "foo", file: "b.ts" });
    assert.ok(
      byFile.hits.some(
        (h) => h.file === "b.ts" && h.role === "import" && h.repo === "web",
      ),
    );
  });

  it("graphFromMaps envelope has no of.repo and no index", async () => {
    const env = graphQuery(sample(), { file: "a.js", symbol: "foo" });
    assert.equal(env.of?.repo, undefined);
    assert.ok(env.of && !("repo" in env.of));
    assert.ok(!("index" in env));
    assert.ok(env.sites.some((s) => s.file === "b.js" && s.role === "call"));
    assert.ok(env.sites.every((s) => s.repo === undefined));
  });

  it("N>=2 envelope has no index; of.repo is the snapshot", async () => {
    const env = graphQuery(federatedCross(), {
      repo: "ui",
      file: "index.ts",
      symbol: "foo",
    });
    assert.ok(!("index" in env));
    assert.equal(env.of?.repo, "ui");
  });

  it('parseQuery("foo repo:ui") keeps repo', () => {
    assert.deepEqual(parseQuery("foo repo:ui"), { symbol: "foo", repo: "ui" });
    assert.deepEqual(parseQuery("symbol:foo file:ts$"), { symbol: "foo", file: "ts$" });
  });

  it("splitSemanticQuery keeps repo like parseQuery", async () => {
    assert.deepEqual(splitSemanticQuery("foo repo:ui"), { phrase: "foo", repo: "ui" });
    assert.deepEqual(splitSemanticQuery("reject empty repo:ui"), {
      phrase: "reject empty",
      repo: "ui",
    });
    assert.deepEqual(splitSemanticQuery("reject empty file:ts$"), {
      phrase: "reject empty",
      file: "ts$",
    });
  });

  it("search and resolve q repo:ui filter before scan/kNN", async () => {
    const decls = federatedDecls();
    const byQuery = searchQuery(decls, { name: "foo", query: "foo repo:ui" });
    assert.ok(byQuery.hits.length >= 1);
    assert.ok(byQuery.hits.every((h) => h.repo === "ui"));
    assert.ok(!byQuery.hits.some((h) => h.repo === "web"));
    const unfiltered = searchQuery(decls, { name: "foo" });
    assert.ok(unfiltered.hits.some((h) => h.repo === "ui"));
    assert.ok(unfiltered.hits.some((h) => h.repo === "web"));

    const GIT_UI = "ui11111";
    const GIT_WEB = "web22222";
    const ui = graphFromMaps(
      {
        "index.ts": file("index.ts", {
          absPath: "/ui/index.ts",
          exports: { foo: { file: "index.ts", line: 1 } },
        }),
        "other.ts": file("other.ts", { absPath: "/ui/other.ts" }),
      },
      {
        "index.ts": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "index.ts///foo/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
      },
      rootsMeta,
      {
        repo: "ui",
        gitMap: {
          commits: {
            [GIT_UI]: { author: "u", at: "2024-01-01T00:00:00Z", message: "ui foo" },
          },
          blame: { "index.ts": [{ start: 1, end: 1, sha: GIT_UI }] },
          decl_lines: {
            "index.ts///foo/function": {
              file: "index.ts",
              symbol: "index.ts///foo/function",
              line_start: 1,
              line_end: 1,
            },
          },
          sha_points: {
            [GIT_UI]: [{ file: "index.ts", symbol: "index.ts///foo/function" }],
          },
        },
        chunkMap: {
          chunks: [
            await chunk("index.ts", "foo rejects empty", {
              symbol: "index.ts///foo/function",
              line: 1,
            }),
            await chunk("other.ts", "other module"),
          ],
        },
      },
    );
    const web = graphFromMaps(
      {
        "index.ts": file("index.ts", {
          absPath: "/web/index.ts",
          exports: { foo: { file: "index.ts", line: 1 } },
        }),
        "extra.ts": file("extra.ts", { absPath: "/web/extra.ts" }),
      },
      {
        "index.ts": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "index.ts///foo/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
      },
      rootsMeta,
      {
        repo: "web",
        gitMap: {
          commits: {
            [GIT_WEB]: { author: "w", at: "2024-01-02T00:00:00Z", message: "web foo" },
          },
          blame: { "index.ts": [{ start: 1, end: 1, sha: GIT_WEB }] },
          decl_lines: {
            "index.ts///foo/function": {
              file: "index.ts",
              symbol: "index.ts///foo/function",
              line_start: 1,
              line_end: 1,
            },
          },
          sha_points: {
            [GIT_WEB]: [{ file: "index.ts", symbol: "index.ts///foo/function" }],
          },
        },
        chunkMap: {
          chunks: [
            await chunk("index.ts", "foo rejects empty", {
              symbol: "index.ts///foo/function",
              line: 1,
            }),
            await chunk("extra.ts", "extra module"),
          ],
        },
      },
    );
    const idx = indexFromMaps([ui, web], rootsMeta);
    const qUi = await resolvePointsQuery(idx, { q: "reject empty repo:ui" });
    assert.ok(qUi.hits.length >= 1);
    assert.ok(qUi.hits.every((h) => h.repo === "ui"));
    assert.ok(!qUi.hits.some((h) => h.repo === "web"));
    const qWeb = await resolvePointsQuery(idx, { q: "reject empty repo:web" });
    assert.ok(qWeb.hits.length >= 1);
    assert.ok(qWeb.hits.every((h) => h.repo === "web"));
    assert.ok(!qWeb.hits.some((h) => h.repo === "ui"));
    const qAll = await resolvePointsQuery(idx, { q: "reject empty" });
    assert.ok(qAll.hits.some((h) => h.repo === "ui"));
    assert.ok(qAll.hits.some((h) => h.repo === "web"));
  });

  it("git and similar use the snapshot matching of.repo when N>=2", async () => {
    const GIT_UI = "ui11111";
    const GIT_WEB = "web22222";
    const ui = graphFromMaps(
      {
        "index.ts": file("index.ts", {
          absPath: "/ui/index.ts",
          exports: { foo: { file: "index.ts", line: 1 } },
        }),
        "other.ts": file("other.ts", { absPath: "/ui/other.ts" }),
      },
      {
        "index.ts": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "index.ts///foo/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
      },
      rootsMeta,
      {
        repo: "ui",
        gitMap: {
          commits: {
            [GIT_UI]: { author: "u", at: "2024-01-01T00:00:00Z", message: "ui foo" },
          },
          blame: { "index.ts": [{ start: 1, end: 1, sha: GIT_UI }] },
          decl_lines: {
            "index.ts///foo/function": {
              file: "index.ts",
              symbol: "index.ts///foo/function",
              line_start: 1,
              line_end: 1,
            },
          },
          sha_points: {
            [GIT_UI]: [{ file: "index.ts", symbol: "index.ts///foo/function" }],
          },
        },
        chunkMap: {
          chunks: [
            await chunk("index.ts", "foo rejects empty", {
              symbol: "index.ts///foo/function",
              line: 1,
            }),
            await chunk("other.ts", "other module"),
          ],
        },
      },
    );
    const web = graphFromMaps(
      {
        "index.ts": file("index.ts", {
          absPath: "/web/index.ts",
          exports: { foo: { file: "index.ts", line: 1 } },
        }),
        "extra.ts": file("extra.ts", { absPath: "/web/extra.ts" }),
      },
      {
        "index.ts": {
          facts: [
            {
              role: "decl",
              name: "foo",
              symbol: "index.ts///foo/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
      },
      rootsMeta,
      {
        repo: "web",
        gitMap: {
          commits: {
            [GIT_WEB]: { author: "w", at: "2024-01-02T00:00:00Z", message: "web foo" },
          },
          blame: { "index.ts": [{ start: 1, end: 1, sha: GIT_WEB }] },
          decl_lines: {
            "index.ts///foo/function": {
              file: "index.ts",
              symbol: "index.ts///foo/function",
              line_start: 1,
              line_end: 1,
            },
          },
          sha_points: {
            [GIT_WEB]: [{ file: "index.ts", symbol: "index.ts///foo/function" }],
          },
        },
        chunkMap: {
          chunks: [
            await chunk("index.ts", "foo rejects empty", {
              symbol: "index.ts///foo/function",
              line: 1,
            }),
            await chunk("extra.ts", "extra module"),
          ],
        },
      },
    );
    const idx = indexFromMaps([ui, web], rootsMeta);
    const webGit = graphQuery(idx, {
      repo: "web",
      file: "index.ts",
      symbol: "foo",
      include: ["git"],
    });
    assert.equal(webGit.of?.repo, "web");
    assert.equal(webGit.git?.sha, GIT_WEB);
    assert.notEqual(webGit.git?.sha, GIT_UI);
    const uiGit = graphQuery(idx, {
      repo: "ui",
      file: "index.ts",
      symbol: "foo",
      include: ["git"],
    });
    assert.equal(uiGit.git?.sha, GIT_UI);

    const webSim = graphQuery(idx, {
      repo: "web",
      file: "index.ts",
      symbol: "foo",
      include: ["similar"],
    });
    assert.ok(webSim.similar?.some((s) => s.file === "extra.ts" && s.repo === "web"));
    assert.ok(!(webSim.similar ?? []).some((s) => s.file === "other.ts"));
    const uiSim = graphQuery(idx, {
      repo: "ui",
      file: "index.ts",
      symbol: "foo",
      include: ["similar"],
    });
    assert.ok(uiSim.similar?.some((s) => s.file === "other.ts" && s.repo === "ui"));
    assert.ok(!(uiSim.similar ?? []).some((s) => s.file === "extra.ts"));
  });
});
