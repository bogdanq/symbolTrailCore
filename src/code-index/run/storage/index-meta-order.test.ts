import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { readJson, writeJson } from "../../../cli/io.ts";
import { parseCatalog, writeWorld } from "./index-meta-write.ts";

const issue = { url: "mock://issues/{id}", re: "(APP-\\d+)" };

const original = {
  db: [
    {
      roots: [
        {
          issue,
          name: "app",
          exposes: { component: "./src/index" },
          federationName: "core",
          path: "/repos/app",
        },
        { path: "/repos/ui", name: "ui" },
      ],
      root: "app",
    },
    { roots: [{ name: "other", issue, path: "/repos/other" }], root: "other" },
  ],
  active: "app",
};

describe("index catalog property order", () => {
  it("retains existing key order while parsing all catalog levels", () => {
    assert.equal(
      JSON.stringify(parseCatalog(original)),
      JSON.stringify(original),
    );
  });

  it("keeps serialized bytes across alternating CLI and watch root shapes", () => {
    const temporary = mkdtempSync(path.join(tmpdir(), "index-meta-order-"));
    const file = path.join(temporary, "index-roots.json");

    const initial = JSON.stringify(
      original,
      null,
      2,
    );

    writeFileSync(file, initial);

    try {
      for (let index = 0; index < 3; index += 1) {
        for (const roots of [
          [
            { name: "app", path: "/repos/app" },
            { name: "ui", path: "/repos/ui" },
          ],
          [
            {
              path: "/repos/app",
              name: "app",
              issue: { re: issue.re, url: issue.url },
            },
            { path: "/repos/ui", name: "ui" },
          ],
        ]) {
          writeJson(file, writeWorld(readJson(file), { root: "app", roots }));
          assert.equal(readFileSync(file, "utf8"), initial);
        }
      }

      writeJson(
        file,
        writeWorld(readJson(file), {
          root: "other",
          roots: [{ path: "/repos/other", name: "other" }],
        }),
      );

      assert.equal(readFileSync(file, "utf8"), initial);
    }

    finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  });

  it("updates values in their existing positions and appends new fields", () => {
    const previous = {
      db: [
        {
          roots: [
            { issue, path: "/repos/app", name: "app" },
            { path: "/repos/ui" },
          ],
          root: "app",
        },
      ],
      active: "app",
    };

    const nextIssue = { re: "(NEW-\\d+)", url: "mock://new/{id}" };

    const next = writeWorld(previous, {
      root: "app",
      roots: [
        { name: "renamed", path: "/repos/ui" },
        { name: "app", path: "/repos/app", issue: nextIssue },
      ],
    });

    assert.deepEqual(
      next.db[0]?.roots.map((root) => Object.keys(root)),
      [
        ["path", "name"],
        ["issue", "path", "name"],
      ],
    );

    assert.equal(next.db[0]?.roots[1]?.issue?.re, nextIssue.re);
    assert.equal(next.db[0]?.roots[1]?.issue?.url, nextIssue.url);

    assert.deepEqual(Object.keys(next.db[0]?.roots[1]?.issue ?? {}), [
      "url",
      "re",
    ]);

    assert.equal(
      JSON.stringify(previous),
      JSON.stringify({
        db: [
          {
            roots: [
              { issue, path: "/repos/app", name: "app" },
              { path: "/repos/ui" },
            ],
            root: "app",
          },
        ],
        active: "app",
      }),
    );
  });

  it("creates a new world and keeps its order on subsequent writes", () => {
    const next = writeWorld(original, {
      root: "new",
      roots: [
        {
          name: "new",
          path: "/repos/new",
          issue: { re: issue.re, url: issue.url },
        },
      ],
    });

    const repeated = writeWorld(next, {
      root: "new",
      roots: [{ path: "/repos/new", name: "new" }],
    });

    assert.equal(JSON.stringify(repeated), JSON.stringify(next));
    assert.equal(next.active, "app");
    assert.equal(JSON.stringify(next.db[0]), JSON.stringify(original.db[0]));
  });

  it("accepts an empty exposes override and rejects malformed manual entries", () => {
    const next = writeWorld(original, {
      root: "app",
      roots: [{ path: "/repos/app", name: "app", exposes: {} }],
    });

    assert.deepEqual(next.db[0]?.roots[0]?.exposes, {});

    for (const exposes of [
      null,
      [],
      "./src/index",
      { component: 1 },
      { "": "./src/index" },
      { component: " " },
    ]) {
      assert.throws(
        () =>
          parseCatalog({
            active: "app",
            db: [
              {
                root: "app",
                roots: [{ name: "app", path: "/repos/app", exposes }],
              },
            ],
          }),
        /index-roots: exposes/,
      );
    }
  });

  it("rejects a malformed saved federation name", () => {
    for (const federationName of [null, 1, "", " ", {}]) {
      assert.throws(
        () =>
          parseCatalog({
            active: "app",
            db: [
              {
                root: "app",
                roots: [{ name: "app", path: "/repos/app", federationName }],
              },
            ],
          }),
        /index-roots: federationName/,
      );
    }
  });
});
