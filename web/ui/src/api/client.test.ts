import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { isNotFoundError } from "./common/errors";
import { fetchFileRow, fetchFileTable } from "./files/client";
import { fetchSourceSlice } from "./source/client";
import { fetchWorldRow } from "./worlds/client";

afterEach(() => mock.restoreAll());

describe("slice API clients", () => {
  it("keeps table filters and path encoding at the HTTP boundary", async () => {
    let requested = "";
    const page = { items: [], total: 0, page: 2, pageSize: 50 };

    mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        requested = String(input);

        return Response.json(page);
      },
    );

    assert.deepEqual(
      await fetchFileTable("a/b", {
        page: 2,
        pageSize: 50,
        sort: "id",
        dir: "desc",
        hideTest: true,
        repo: "web & ui",
        prefix: "src/a b/",
      }),
      page,
    );

    const url = new URL(requested, "http://local");

    assert.equal(url.pathname, "/api/w/a%2Fb/files");

    assert.deepEqual(Object.fromEntries(url.searchParams), {
      page: "2",
      pageSize: "50",
      dir: "desc",
      sort: "id",
      test: "0",
      repo: "web & ui",
      prefix: "src/a b/",
    });
  });

  it("rejects a malformed paginated response", async () => {
    mock.method(
      globalThis,
      "fetch",
      async () => Response.json({ items: [], total: 0, page: 0, pageSize: 0 }),
    );

    await assert.rejects(
      fetchFileTable("alpha", {
        page: 0,
        pageSize: 50,
        sort: null,
        dir: "asc",
        hideTest: false,
        repo: null,
        prefix: "",
      }),
      /срез не разобран/,
    );
  });

  it("preserves structured errors before interpreting a 404 as a missing selection", async () => {
    mock.method(
      globalThis,
      "fetch",
      async () =>
        Response.json(
          { code: "missingDb", message: "нет базы" },
          { status: 404 },
        ),
    );

    await assert.rejects(
      fetchFileRow(
        "alpha",
        "web",
        "src/a.ts",
      ),
      (error: unknown) => {
        assert.equal(isNotFoundError(error), false);
        assert.ok(error instanceof Error);
        assert.equal(error.message, "нет базы");
        assert.equal(Reflect.get(error, "code"), "missingDb");

        return true;
      },
    );

    mock.restoreAll();

    mock.method(
      globalThis,
      "fetch",
      async () => new Response("missing", { status: 404 }),
    );

    await assert.rejects(
      fetchFileRow(
        "alpha",
        "web",
        "src/a.ts",
      ),
      isNotFoundError,
    );
  });

  it("retains HTTP status and server messages when a slice request fails", async () => {
    mock.method(
      globalThis,
      "fetch",
      async () => Response.json({ message: "недоступно" }, { status: 503 }),
    );

    await assert.rejects(fetchWorldRow("alpha"), {
      message: "недоступно (503)",
    });

    mock.restoreAll();

    mock.method(
      globalThis,
      "fetch",
      async () => new Response("bad json"),
    );

    await assert.rejects(fetchWorldRow("alpha"), {
      message: "срез не разобран (200)",
    });
  });

  it("accepts empty source text and forwards source bounds", async () => {
    let requested = "";
    const source = { absPath: "/root/a b.ts", text: "", startLine: 7 };

    mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        requested = String(input);

        return Response.json(source);
      },
    );

    assert.deepEqual(
      await fetchSourceSlice(
        "alpha",
        "web",
        "a b.ts",
        { line: 7, span: "full" },
      ),
      source,
    );

    const url = new URL(requested, "http://local");

    assert.equal(url.pathname, "/api/w/alpha/source");

    assert.deepEqual(Object.fromEntries(url.searchParams), {
      repo: "web",
      file: "a b.ts",
      span: "full",
      line: "7",
    });
  });
});
