import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  issueTemplateFor,
  parseCatalog,
  resolveWorld,
  worldByRepoName,
  writeWorld,
} from "./index-meta-write.ts";

const issue = { re: "\\b(GRAPH-\\d+)\\b", url: "mock://issues/{id}" };

const catalog = {
  active: "nodejs",
  db: [
    {
      root: "nodejs",
      roots: [
        { name: "nodejs", path: "/repos/nodejs", issue },
        { name: "ui", path: "/repos/ui" },
      ],
    },
    {
      root: "other",
      roots: [{ name: "other", path: "/repos/other" }],
    },
  ],
};

describe("parseCatalog", () => {
  it("reads db worlds", () => {
    assert.deepEqual(parseCatalog(catalog), catalog);
  });

  it("reads a flat file as one world centered on the root path", () => {
    const flat = {
      root: "/repos/web",
      issue,
      roots: [
        { name: "ui", path: "/repos/ui", pkg: "@x/ui" },
        { name: "web", path: "/repos/web" },
      ],
    };

    assert.deepEqual(parseCatalog(flat), {
      active: "web",
      db: [
        {
          root: "web",
          roots: [
            { name: "ui", path: "/repos/ui" },
            { name: "web", path: "/repos/web", issue },
          ],
        },
      ],
    });
  });

  it("uses the first member when the flat file has no root field", () => {
    assert.deepEqual(
      parseCatalog([{ path: "/repos/ui" }, { name: "web", path: "/repos/web" }]),
      {
        active: "ui",
        db: [
          {
            root: "ui",
            roots: [
              { name: "ui", path: "/repos/ui" },
              { name: "web", path: "/repos/web" },
            ],
          },
        ],
      },
    );
  });

  it("reads a lone root path as one world and keeps the member issue", () => {
    const memberIssue = { re: "\\b(APP-\\d+)\\b", url: "mock://app/{id}" };

    assert.deepEqual(
      parseCatalog({
        root: "/repos/host",
        issue,
        roots: [{ name: "app", path: "/repos/app", issue: memberIssue }],
      }),
      {
        active: "app",
        db: [
          {
            root: "app",
            roots: [{ name: "app", path: "/repos/app", issue: memberIssue }],
          },
        ],
      },
    );
    assert.deepEqual(parseCatalog({ root: "/repos/host", issue }), {
      active: "host",
      db: [
        {
          root: "host",
          roots: [{ name: "host", path: "/repos/host", issue }],
        },
      ],
    });
  });

  it("throws when root is not a member name, roots are empty, or a world name repeats", () => {
    assert.throws(
      () =>
        parseCatalog({
          active: "a",
          db: [{ root: "nope", roots: [{ name: "a", path: "/a" }] }],
        }),
      /is not a roots name/,
    );
    assert.throws(
      () => parseCatalog({ active: "a", db: [{ root: "a", roots: [] }] }),
      /empty roots/,
    );
    assert.throws(() => parseCatalog({ active: "a", db: [] }), /db is empty/);
    assert.throws(
      () =>
        parseCatalog({
          active: "a",
          db: [
            { root: "a", roots: [{ name: "a", path: "/a" }] },
            { root: "a", roots: [{ name: "a", path: "/b" }] },
          ],
        }),
      /duplicate world a/,
    );
  });

  it("rejects a broken world record", () => {
    assert.throws(
      () =>
        parseCatalog({
          active: "a",
          db: [{ root: "a", roots: [{ name: "a" }] }],
        }),
      /member has no path/,
    );
    assert.throws(
      () =>
        parseCatalog({
          active: "a",
          db: [{ roots: [{ name: "a", path: "/a" }] }],
        }),
      /world has no name/,
    );
    assert.throws(
      () => parseCatalog({ active: "a", db: [null] }),
      /world is not a record/,
    );
    assert.throws(
      () =>
        parseCatalog({
          active: "..",
          db: [{ root: "..", roots: [{ name: "..", path: "/a" }] }],
        }),
      /bad world name/,
    );
  });
});

describe("writeWorld", () => {
  it("replaces one world and leaves the other and active in place", () => {
    const next = writeWorld(catalog, {
      root: "other",
      roots: [
        { name: "other", path: "/repos/other" },
        { name: "ui", path: "/repos/ui" },
      ],
    });

    assert.equal(next.active, "nodejs");
    assert.deepEqual(next.db[0], catalog.db[0]);
    assert.deepEqual(next.db[1], {
      root: "other",
      roots: [
        { name: "other", path: "/repos/other" },
        { name: "ui", path: "/repos/ui" },
      ],
    });
  });

  it("keeps a flat file as the first world when another world is written", () => {
    const next = writeWorld(
      {
        root: "/repos/ui",
        issue,
        roots: [
          { name: "ui", path: "/repos/ui" },
          { name: "web", path: "/repos/web" },
        ],
      },
      { root: "other", roots: [{ name: "other", path: "/repos/other" }] },
    );

    assert.equal(next.active, "ui");
    assert.deepEqual(next.db, [
      {
        root: "ui",
        roots: [
          { name: "ui", path: "/repos/ui", issue },
          { name: "web", path: "/repos/web" },
        ],
      },
      { root: "other", roots: [{ name: "other", path: "/repos/other" }] },
    ]);
  });

  it("points active at the written world only when the previous active is missing", () => {
    const next = writeWorld(
      {
        active: "gone",
        db: [{ root: "nodejs", roots: [{ name: "nodejs", path: "/repos/nodejs" }] }],
      },
      { root: "other", roots: [{ name: "other", path: "/repos/other" }] },
    );

    assert.equal(next.active, "other");
    assert.equal(next.db[0]?.root, "nodejs");
    assert.equal(next.db[1]?.root, "other");
  });

  it("keeps issue on the member with this path", () => {
    const next = writeWorld(catalog, {
      root: "nodejs",
      roots: [
        { name: "nodejs", path: "/repos/nodejs" },
        { name: "ui", path: "/repos/ui" },
      ],
    });

    assert.equal(next.active, "nodejs");
    assert.deepEqual(next.db[0]?.roots[0]?.issue, issue);
    assert.deepEqual(issueTemplateFor(catalog, "/repos/nodejs"), issue);
    assert.equal(issueTemplateFor(catalog, "/repos/ui"), undefined);
  });
});

describe("worldByRepoName", () => {
  it("finds a world by its root or by a member name", () => {
    const parsed = parseCatalog(catalog);

    if (!parsed) throw new Error("catalog missing");

    assert.equal(worldByRepoName(parsed, "other").root, "other");
    assert.equal(worldByRepoName(parsed, "ui").root, "nodejs");
  });

  it("throws when the repo name is not in the roots file", () => {
    const parsed = parseCatalog(catalog);

    if (!parsed) throw new Error("catalog missing");

    assert.throws(() => worldByRepoName(parsed, "missing"), /repo missing is missing/);
  });

  it("resolveWorld matches db root and not a member name", () => {
    const parsed = parseCatalog(catalog);

    if (!parsed) throw new Error("catalog missing");

    assert.equal(resolveWorld(parsed, "nodejs").root, "nodejs");
    assert.throws(() => resolveWorld(parsed, "ui"), /world ui is missing/);
  });
});
