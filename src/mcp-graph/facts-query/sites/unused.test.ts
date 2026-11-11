import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { deadCard } from "../card/dead/index.ts";
import { graphQuery } from "../index.ts";
import { graphFromMaps, indexFromMaps } from "../../load";
import { readFileSkeleton } from "../../../sqlite/store";
import { file } from "../fixtures.ts";
import {
  openIndex,
  openIndexRead,
  writeRepo,
  type RepoMaps,
} from "../../../sqlite/store.ts";
import type { FactsEnvelope } from "../../types";

describe("unused / implementations", () => {
  it("view unused: decl with no call/ref/import is of + count 0 + sites []", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { bar: { file: "a.js", line: 1 } } }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "bar",
              symbol: "a.js///bar/function",
              line: 1,
              declKind: "function",
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", symbol: "bar", view: "unused" });
    assert.equal(env.of?.file, "a.js");
    assert.equal(env.of?.name, "bar");
    assert.equal(env.of?.role, "decl");
    assert.equal(env.count, 0);
    assert.deepEqual(env.sites, []);
    assert.deepEqual(env.counts, { prod: 0, test: 0 });
    assert.equal(env.why, undefined);
  });

  it("view unused on file: hits unused export bar, not live foo() from b.js", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          exports: {
            foo: { file: "a.js", line: 1 },
            bar: { file: "a.js", line: 4 },
          },
          in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 1 }],
        }),
        "b.js": file("b.js", {
          out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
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
            {
              role: "decl",
              name: "bar",
              symbol: "a.js///bar/function",
              line: 4,
              declKind: "function",
            },
            {
              role: "decl",
              name: "local",
              symbol: "a.js///local/function",
              line: 6,
              declKind: "function",
            },
          ],
        },
        "b.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "b.js//x/foo/call",
              line: 2,
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", view: "unused" });
    assert.equal(env.of?.file, "a.js");
    assert.equal(env.of?.role, "file");
    assert.equal(env.count, 2);
    assert.deepEqual(env.sites, []);
    assert.deepEqual(env.counts, { prod: 2, test: 0 });

    assert.deepEqual((env.hits ?? []).map((h) => h.name).sort(), [
      "bar",
      "local",
    ]);

    assert.equal(
      env.hits?.some((h) => h.name === "foo"),
      false,
    );

    const repo = graphQuery(g, { view: "unused" });
    assert.equal(repo.of, undefined);

    assert.deepEqual((repo.hits ?? []).map((h) => h.name).sort(), [
      "bar",
      "local",
    ]);

    const one = graphQuery(g, { files: ["a.js"], view: "unused" });
    assert.equal(one.of?.file, "a.js");

    assert.deepEqual((one.hits ?? []).map((h) => h.name).sort(), [
      "bar",
      "local",
    ]);
  });

  it("impact hides test sites unless include test; unused counts prod 0", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", {
          exports: { foo: { file: "a.js", line: 1 } },
          in: [
            { from: "a.test.js", kind: "import", specifiers: ["foo"], line: 1 },
          ],
        }),
        "a.test.js": file("a.test.js", {
          tag: "test",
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
        "a.test.js": {
          facts: [
            {
              role: "call",
              name: "foo",
              symbol: "a.test.js//x/foo/call",
              line: 2,
              origin: { file: "a.js", symbol: "a.js///foo/function" },
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const impact = graphQuery(g, { file: "a.js", symbol: "foo" });
    assert.equal(impact.count, 0);
    assert.deepEqual(impact.sites, []);

    const withTest = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      include: ["test"],
    });

    assert.equal(
      withTest.sites.some((s) => s.role === "call" && s.file === "a.test.js"),
      true,
    );

    const unused = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      view: "unused",
    });

    assert.equal(unused.count, 0);
    assert.deepEqual(unused.sites, []);
    assert.equal(unused.counts?.prod, 0);
    assert.ok((unused.counts?.test ?? 0) > 0);
  });

  it("unused catalog skips constructor, includes unused parameter", () => {
    const g = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { C: { file: "a.js", line: 1 } } }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "C",
              symbol: "a.js///C/class",
              line: 1,
              declKind: "class",
            },
            {
              role: "decl",
              name: "constructor",
              symbol: "a.js/C//constructor/method",
              line: 2,
              declKind: "method",
              inClass: "C",
            },
            {
              role: "decl",
              name: "h",
              symbol: "a.js/foo//h/parameter",
              line: 4,
              declKind: "parameter",
              inFunction: "foo",
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", view: "unused" });

    assert.equal(
      env.hits?.some((h) => h.name === "C"),
      true,
    );

    assert.equal(
      env.hits?.some((h) => h.name === "h"),
      true,
    );

    assert.equal(
      env.hits?.some((h) => h.name === "constructor"),
      false,
    );
  });

  it("unused catalog includes unused parameter h, not apply(h){ h(); }", () => {
    const unusedH = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { apply: { file: "a.js", line: 1 } } }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "apply",
              symbol: "a.js///apply/function",
              line: 1,
              declKind: "function",
            },
            {
              role: "decl",
              name: "h",
              symbol: "a.js/apply//h/parameter",
              line: 1,
              declKind: "parameter",
              inFunction: "apply",
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const unusedEnv = graphQuery(unusedH, { file: "a.js", view: "unused" });

    assert.ok(
      unusedEnv.hits?.some(
        (h) => h.name === "h" && h.symbol === "a.js/apply//h/parameter",
      ),
      "unused parameter h is a catalog hit",
    );

    const calledH = graphFromMaps(
      {
        "a.js": file("a.js", { exports: { apply: { file: "a.js", line: 1 } } }),
      },
      {
        "a.js": {
          facts: [
            {
              role: "decl",
              name: "apply",
              symbol: "a.js///apply/function",
              line: 1,
              declKind: "function",
            },
            {
              role: "decl",
              name: "h",
              symbol: "a.js/apply//h/parameter",
              line: 1,
              declKind: "parameter",
              inFunction: "apply",
            },
            {
              role: "call",
              name: "h",
              symbol: "a.js/apply//h/call",
              line: 1,
              inFunction: "apply",
              parent: "a.js///apply/function",
              origin: { file: "a.js", symbol: "a.js/apply//h/parameter" },
            },
          ],
        },
      },
      { root: "/proj" },
    );

    const calledEnv = graphQuery(calledH, { file: "a.js", view: "unused" });

    assert.equal(
      calledEnv.hits?.some((h) => h.name === "h"),
      false,
      "h() with origin.symbol of parameter h is not unused",
    );
  });

  it("import { foo } through barrel keeps foo in a.js live", () => {
    const g = graphFromMaps(
      barrelFileMap(true),
      barrelFacts(),
      { root: "/proj" },
    );

    const symbol = graphQuery(g, {
      file: "a.js",
      symbol: "foo",
      view: "unused",
    });

    assert.ok((symbol.count ?? 0) > 0);

    assert.equal(
      symbol.sites.some(
        (s) => s.role === "import" && s.file === "b.js" && s.name === "foo",
      ),
      true,
    );

    const catalog = graphQuery(g, { file: "a.js", view: "unused" });

    assert.equal(
      (catalog.hits ?? []).some((h) => h.name === "foo"),
      false,
    );

    assert.equal(catalog.counts?.prod, 0);

    const alone = graphFromMaps(
      barrelFileMap(false),
      barrelFacts(),
      { root: "/proj" },
    );

    const dead = graphQuery(alone, {
      file: "a.js",
      symbol: "foo",
      view: "unused",
    });

    assert.equal(dead.count, 0);
    assert.deepEqual(dead.sites, []);
  });

  it("SQL unused catalog follows reexport to the import in b.js", () => {
    const live = sqlUnused(barrelMaps(true));
    assert.ok((live.symbol.count ?? 0) > 0);

    assert.equal(
      live.symbol.sites.some((s) => s.role === "import" && s.file === "b.js"),
      true,
    );

    assert.equal(
      (live.catalog.hits ?? []).some((h) => h.name === "foo"),
      false,
    );

    assert.equal(live.catalog.counts?.prod, 0);

    const alone = sqlUnused(barrelMaps(false));

    assert.equal(
      alone.catalog.hits?.some((h) => h.name === "foo"),
      true,
    );

    assert.equal(alone.catalog.counts?.prod, 1);
  });

  it("unused catalog keeps full counts when limit slices hits", () => {
    const facts = [];

    for (let i = 0; i < 11; i++) {
      facts.push({
        role: "decl" as const,
        name: `f${i}`,
        symbol: `a.js///f${i}/function`,
        line: i + 1,
        declKind: "function" as const,
      });
    }

    const g = graphFromMaps(
      { "a.js": file("a.js") },
      { "a.js": { facts } },
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", view: "unused", limit: 10 });
    assert.equal(env.hits?.length, 10);
    assert.equal(env.counts?.prod, 11);
    assert.equal(env.truncated, true);
  });

  it("unused catalog skips anonymous and type field, keeps parameter c", () => {
    const maps = anonymousMaps();

    const g = graphFromMaps(
      maps.fileMap,
      maps.factsMap,
      { root: "/proj" },
    );

    const env = graphQuery(g, { file: "a.js", view: "unused" });

    const names = (env.hits ?? []).map((h) => h.name);

    assert.equal(names.includes("anonymous"), false);
    assert.equal(names.includes("x"), false);
    assert.equal(names.includes("c"), true);
    assert.equal(names.includes("Foo"), true);
    assert.equal(names.includes("y"), true);
    assert.equal(env.counts?.prod, 4);

    const catalog = deadCard(g, { src: "a.js" });
    assert.doesNotMatch(catalog, /\banonymous\b|\bx\b/);
    assert.match(catalog, /Foo/);

    const sql = sqlCatalog(maps);

    const sqlNames = (sql.hits ?? []).map((h) => h.name);

    assert.equal(sqlNames.includes("anonymous"), false);
    assert.equal(sqlNames.includes("x"), false);
    assert.equal(sqlNames.includes("c"), true);
    assert.equal(sqlNames.includes("Foo"), true);
    assert.equal(sqlNames.includes("y"), true);
    assert.equal(sql.counts?.prod, 4);
  });
});

function anonymousMaps(): RepoMaps {
  return {
    fileMap: { "a.js": file("a.js") },
    factsMap: {
      "a.js": {
        facts: [
          {
            role: "decl",
            name: "anonymous",
            symbol: "a.js/find/anonymous/function",
            line: 1,
            declKind: "function",
            inFunction: "find",
          },
          {
            role: "decl",
            name: "c",
            symbol: "a.js/anonymous/c/parameter",
            line: 1,
            declKind: "parameter",
            inFunction: "anonymous",
          },
          {
            role: "decl",
            name: "Foo",
            symbol: "a.js///Foo/type",
            line: 2,
            declKind: "type",
          },
          {
            role: "decl",
            name: "x",
            symbol: "a.js//Foo/x/variable",
            line: 2,
            declKind: "variable",
            parent: "a.js///Foo/type",
          },
          {
            role: "decl",
            name: "C",
            symbol: "a.js///C/class",
            line: 4,
            declKind: "class",
          },
          {
            role: "decl",
            name: "y",
            symbol: "a.js/C//y/variable",
            line: 5,
            declKind: "variable",
            inClass: "C",
          },
        ],
      },
    },
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

function sqlCatalog(maps: RepoMaps): FactsEnvelope {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "unused-anon-"));
  const dbPath = path.join(dir, "index.sqlite");
  const writeDb = openIndex(dbPath);

  try {
    writeRepo(
      writeDb,
      "app",
      maps,
      { root: "/proj", at: "t" },
    );
  }

  finally {
    writeDb.close();
  }

  const db = openIndexRead(dbPath);

  try {
    const skel = readFileSkeleton(db, "app");

    const sqlGraph = graphFromMaps(
      skel,
      {},
      { root: "/proj", at: "t" },
      { repo: "app" },
    );

    sqlGraph.sql = { db, repo: "app" };

    const index = indexFromMaps([sqlGraph], {
      root: dir,
      roots: [{ name: "app", path: "/proj" }],
    });

    index.db = db;

    return graphQuery(index, { file: "a.js", view: "unused" });
  }

  finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function barrelFacts() {
  return {
    "a.js": {
      facts: [
        {
          role: "decl" as const,
          name: "foo",
          symbol: "a.js///foo/function",
          line: 1,
          declKind: "function" as const,
        },
      ],
    },
  };
}

function barrelFileMap(withImporter: boolean) {
  return {
    "a.js": file("a.js", {
      exports: { foo: { file: "a.js", line: 1 } },
      in: [
        {
          from: "barrel.js",
          kind: "reexport" as const,
          specifiers: ["foo"],
          line: 1,
        },
      ],
    }),
    "barrel.js": file("barrel.js", {
      exports: { foo: { file: "a.js", line: 1 } },
      out: [
        { to: "a.js", kind: "reexport" as const, specifiers: ["foo"], line: 1 },
      ],
      ...(withImporter
        ? {
            in: [
              {
                from: "b.js",
                kind: "import" as const,
                specifiers: ["foo"],
                line: 1,
              },
            ],
          }
        : {}),
    }),
    ...(withImporter
      ? {
          "b.js": file("b.js", {
            out: [
              {
                to: "barrel.js",
                kind: "import" as const,
                specifiers: ["foo"],
                line: 1,
              },
            ],
          }),
        }
      : {}),
  };
}

function barrelMaps(withImporter: boolean): RepoMaps {
  return {
    fileMap: barrelFileMap(withImporter),
    factsMap: barrelFacts(),
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

function sqlUnused(maps: RepoMaps): {
  symbol: FactsEnvelope;
  catalog: FactsEnvelope;
} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "unused-barrel-"));
  const dbPath = path.join(dir, "index.sqlite");
  const writeDb = openIndex(dbPath);

  try {
    writeRepo(
      writeDb,
      "app",
      maps,
      { root: "/proj", at: "t" },
    );
  }

  finally {
    writeDb.close();
  }

  const db = openIndexRead(dbPath);

  try {
    const skel = readFileSkeleton(db, "app");

    const sqlGraph = graphFromMaps(
      skel,
      {},
      { root: "/proj", at: "t" },
      { repo: "app" },
    );

    sqlGraph.sql = { db, repo: "app" };

    const index = indexFromMaps([sqlGraph], {
      root: dir,
      roots: [{ name: "app", path: "/proj" }],
    });

    index.db = db;

    return {
      symbol: graphQuery(index, {
        file: "a.js",
        symbol: "foo",
        view: "unused",
      }),
      catalog: graphQuery(index, { file: "a.js", view: "unused" }),
    };
  }

  finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
