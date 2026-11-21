import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { fetchFileEdgeNames, fetchFileEdges, fetchFileNames } from "./client";

afterEach(() => mock.restoreAll());

describe("file body name page API boundary", () => {
  it("encodes the file scope and page and retains row identity", async () => {
    let requested = "";

    const result = {
      items: [
        {
          edgeId: 3,
          ord: 12,
          name: "*",
          kind: "reexport",
          targetRepo: "other",
          targetFile: "lib/index.ts",
        },
      ],
      total: 101,
      page: 2,
      pageSize: 50,
    };

    mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        requested = String(input);

        return Response.json(result);
      },
    );

    assert.deepEqual(
      await fetchFileNames(
        "a/b",
        "repo&name",
        "dir/a+b.ts",
        2,
        50,
      ),
      result,
    );

    const url = new URL(requested, "http://localhost");
    assert.equal(url.pathname, "/api/w/a%2Fb/file-names");

    assert.deepEqual(Object.fromEntries(url.searchParams), {
      repo: "repo&name",
      file: "dir/a+b.ts",
      page: "2",
      pageSize: "50",
    });
  });

  it("rejects malformed rows and missing page totals", async () => {
    const valid = {
      edgeId: 1,
      ord: 0,
      name: "foo",
      targetRepo: "other",
      targetFile: "file.ts",
      kind: "import",
    };

    let body: unknown;

    mock.method(
      globalThis,
      "fetch",
      async () => Response.json(body),
    );

    for (const item of [
      { ...valid, edgeId: 0 },
      { ...valid, ord: 0.5 },
      { ...valid, targetRepo: null },
      { ...valid, kind: "call" },
    ]) {
      body = { items: [item], total: 1, page: 0, pageSize: 50 };

      await assert.rejects(
        fetchFileNames(
          "world",
          "app",
          "file.ts",
          0,
          50,
        ),
        /срез не разобран/,
      );
    }

    body = { items: [], page: 0, pageSize: 50 };

    await assert.rejects(
      fetchFileNames(
        "world",
        "app",
        "file.ts",
        0,
        50,
      ),
      /срез не разобран/,
    );
  });
});

describe("file edge pagination API boundary", () => {
  it("encodes world, edge id and cursor and preserves duplicate names with ord", async () => {
    let requested = "";

    const result = {
      items: [
        { ord: 3, name: "same", line: null, declaration: null },
        {
          ord: 9,
          name: "same",
          line: 8,
          declaration: { file: "other.ts", line: 40 },
        },
      ],
      nextCursor: "next",
    };

    mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        requested = String(input);

        return Response.json(result);
      },
    );

    assert.deepEqual(
      await fetchFileEdgeNames(
        "a/b",
        27,
        "a+/=",
      ),
      result,
    );

    const url = new URL(requested, "http://localhost");
    assert.equal(url.pathname, "/api/w/a%2Fb/file-edge-names");
    assert.equal(url.searchParams.get("edgeId"), "27");
    assert.equal(url.searchParams.get("cursor"), "a+/=");
  });

  it("rejects malformed name pages and incomplete bounded edge metadata", async () => {
    let body: unknown = null;

    mock.method(
      globalThis,
      "fetch",
      async () => Response.json(body),
    );

    for (const invalid of [
      { items: [] },
      { items: [], nextCursor: 1 },
      {
        items: [{ ord: -1, name: "foo", line: null, declaration: null }],
        nextCursor: null,
      },
      {
        items: [{ ord: 0.5, name: "foo", line: null, declaration: null }],
        nextCursor: null,
      },
      { items: [{ ord: 0, name: "foo", line: null }], nextCursor: null },
    ]) {
      body = invalid;

      await assert.rejects(
        fetchFileEdgeNames(
          "world",
          1,
          null,
        ),
        /срез не разобран/,
      );
    }

    body = {
      items: [
        {
          id: 1,
          fromRepo: "app",
          fromFile: "a.ts",
          toRepo: "app",
          toFile: "b.ts",
          kind: "import",
          line: 1,
          names: [],
        },
      ],
      total: 1,
      page: 0,
      pageSize: 50,
    };

    await assert.rejects(
      fetchFileEdges("world", {
        repo: "app",
        file: "a.ts",
        direction: "out",
        page: 0,
        pageSize: 50,
      }),
      /срез не разобран/,
    );
  });
});
