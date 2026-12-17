import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, mock } from "node:test";
import type { Fact } from "../../../src/code-index/fact-graph/index.ts";
import {
  openIndex,
  writeRepo,
  type RepoMaps,
} from "../../../src/sqlite/store.ts";
import { parsePageQuery } from "./page.ts";
import { readPlaces } from "./symbol-places.ts";

it("keeps result uses scoped to both repositories and counts a shared origin and binding once", () => {
  const db = openIndex(":memory:");
  const file = "a.ts";
  const binding = { file, symbol: "res" };

  try {
    for (const repo of ["lib", "app", "other"]) {
      const facts: Fact[] = [
        { role: "decl", name: "foo", symbol: "foo", line: 1 },
        {
          role: "decl",
          name: "res",
          symbol: binding.symbol,
          line: 2,
          initializedBy: "foo",
          initializedByRepo: repo === "app" ? "lib" : undefined,
        },
        {
          role: "call",
          name: "res",
          symbol: "use",
          line: 3,
          origin: binding,
          binding,
        },
        {
          role: "ref",
          name: "res",
          symbol: "read",
          line: 4,
          origin: binding,
          access: "read",
        },
        {
          role: "ref",
          name: "res",
          symbol: "write",
          line: 5,
          origin: binding,
          access: "write",
        },
      ];

      writeRepo(
        db,
        repo,
        placeMaps(
          file,
          "/missing/a.ts",
          facts,
        ),
        { root: "/missing", at: "test" },
      );
    }

    const query = parsePageQuery(new URLSearchParams());

    const places = readPlaces(
      db,
      "lib",
      file,
      "foo",
      query,
    );

    assert.deepEqual(
      places.items.map((row) => [row.repo, row.line, row.resultUsage]),
      [
        ["app", 3, true],
        ["lib", 3, true],
        ["app", 4, true],
        ["lib", 4, true],
      ],
    );

    assert.equal(
      readPlaces(
        db,
        "app",
        file,
        "foo",
        query,
      ).total,
      0,
    );

    assert.equal(
      readPlaces(
        db,
        "lib",
        "other.ts",
        "foo",
        query,
      ).total,
      0,
    );
  }

  finally {
    db.close();
  }
});

it("keeps ids and call positions across a page boundary and reads each source once per batch", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "place-page-"));
  const file = path.join(dir, "calls.js");
  fs.writeFileSync(file, Array.from({ length: 61 }, () => "foo()").join("; "));
  const db = openIndex(path.join(dir, "index.sqlite"));

  try {
    writeRepo(
      db,
      "b",
      placeMaps(
        "calls.js",
        file,
        Array.from({ length: 61 }, () => ({
          role: "call",
          name: "foo",
          symbol: "local",
          line: 1,
          args: ["value"],
          origin: { repo: "a", file: "decl.js", symbol: "foo" },
        })),
      ),
      { root: dir, at: "test" },
    );

    const spy = mock.method(fs, "openSync");
    const ids: number[] = [];

    for (let page = 0; page < 4; page += 1) {
      const result = readPlaces(
        db,
        "a",
        "decl.js",
        "foo",
        parsePageQuery(
          new URLSearchParams({ pageSize: "20", page: String(page) }),
        ),
      );

      assert.equal(result.total, 61);
      assert.equal(result.items[0]?.position, page * 20);
      assert.equal(result.items[0]?.nth, page * 20);
      assert.equal(result.items[0]?.repo, "b");
      assert.equal(result.items[0]?.source?.startLine, 1);
      assert.equal(result.items[0]?.sourceError, null);
      ids.push(...result.items.map((item) => item.id));
    }

    assert.equal(new Set(ids).size, 61);

    assert.equal(
      spy.mock.calls.filter((call) => call.arguments[0] === file).length,
      4,
    );

    spy.mock.restore();
    fs.unlinkSync(file);

    const missing = readPlaces(
      db,
      "a",
      "decl.js",
      "foo",
      parsePageQuery(new URLSearchParams()),
    );

    assert.equal(missing.items[0]?.source, null);
    assert.match(missing.items[0]?.sourceError ?? "", /ENOENT/);
  }

  finally {
    mock.restoreAll();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it("sorts places by role before paging and counts exact targets across pages", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "place-roles-"));
  const file = path.join(dir, "uses.ts");

  fs.writeFileSync(
    file,
    [
      'import { Session } from "./types";',
      "let session: Session | Session;",
      "const saved = Session;",
      "Session = saved;",
      "Session();",
    ].join("\n"),
  );

  const db = openIndex(path.join(dir, "index.sqlite"));
  const origin = { repo: "a", file: "types.ts", symbol: "Session" };

  const uses: Fact[] = [
    { role: "decl", line: 1, name: "Session", symbol: "imported", origin },
    { role: "type", line: 2, name: "Session", symbol: "type1", origin },
    { role: "type", line: 2, name: "Session", symbol: "type2", origin },
    {
      role: "ref",
      line: 3,
      name: "Session",
      symbol: "read",
      access: "read",
      origin,
    },
    {
      role: "ref",
      line: 4,
      name: "Session",
      symbol: "write",
      access: "write",
      origin,
    },
    {
      role: "call",
      line: 5,
      name: "Session",
      symbol: "call",
      args: [],
      origin,
    },
  ];

  try {
    writeRepo(
      db,
      "a",
      placeMaps(
        "uses.ts",
        file,
        [
          ...uses,
          { ...uses[1]!, origin: { ...origin, file: "other.ts" } },
          { ...uses[1]!, origin: { ...origin, symbol: "Other" } },
          { ...uses[1]!, origin: { ...origin, repo: "b" } },
        ],
      ),
      { root: dir, at: "test" },
    );

    writeRepo(
      db,
      "b",
      placeMaps(
        "uses.ts",
        file,
        [uses[1]!],
      ),
      { root: dir, at: "test" },
    );

    const items = [];
    const roleCounts = { decl: 1, type: 3, ref: 2, call: 1 };

    for (let page = 0; page < 4; page += 1) {
      const result = readPlaces(
        db,
        "a",
        "types.ts",
        "Session",
        parsePageQuery(
          new URLSearchParams({ page: String(page), pageSize: "2" }),
        ),
      );

      assert.equal(result.total, 7);
      assert.deepEqual(result.roleCounts, roleCounts);
      assert.equal(result.page, page);
      assert.equal(result.pageSize, 2);
      items.push(...result.items);
    }

    assert.equal(new Set(items.map((item) => item.id)).size, 7);

    assert.deepEqual(
      items.map((item) => [item.repo, item.line, item.role]),
      [
        ["a", 5, "call"],
        ["a", 1, "decl"],
        ["a", 2, "type"],
        ["a", 2, "type"],
        ["b", 2, "type"],
        ["a", 3, "ref"],
        ["a", 4, "ref"],
      ],
    );

    assert.deepEqual(
      items.map((item) => item.nth),
      [0, 0, 0, 1, 0, 0, 0],
    );

    assert.ok(items.every((item) => item.args.length === 0));
    assert.ok(items.every((item) => item.sourceError === null));

    for (const item of items) {
      assert.match(item.source?.text ?? "", /let session: Session \| Session/);
    }

    const empty = readPlaces(
      db,
      "a",
      "types.ts",
      "Session",
      parsePageQuery(new URLSearchParams({ page: "4", pageSize: "2" })),
    );

    assert.equal(empty.total, 7);
    assert.deepEqual(empty.roleCounts, roleCounts);
    assert.deepEqual(empty.items, []);
  }

  finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function placeMaps(file: string, absPath: string, facts: Fact[]): RepoMaps {
  return {
    fileMap: {
      [file]: { id: file, absPath, in: [], out: [], exports: {} },
    },
    factsMap: { [file]: { facts } },
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}
