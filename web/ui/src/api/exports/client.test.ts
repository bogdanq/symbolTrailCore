import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { fetchFileExports, fetchExportRefs } from "./client";

afterEach(() => mock.restoreAll());

describe("export page API boundary", () => {
  it("encodes each scope and keeps page totals and declaration addresses", async () => {
    const requests: URL[] = [];

    const exports = {
      items: [{ name: "alias", file: "decl.ts", line: 7 }],
      total: 101,
      page: 2,
      pageSize: 50,
    };

    const refs = {
      items: [{ repo: "other", file: "caller.ts", line: 10, role: "write" }],
      total: 51,
      page: 1,
      pageSize: 50,
    };

    mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(url);

        return Response.json(
          url.pathname.endsWith("/file-exports") ? exports : refs,
        );
      },
    );

    assert.deepEqual(
      await fetchFileExports(
        "a/b",
        "repo&name",
        "dir/a+b.ts",
        2,
        50,
      ),
      exports,
    );

    assert.deepEqual(
      await fetchExportRefs(
        "a/b",
        "repo&name",
        "dir/a+b.ts",
        "name&+",
        1,
        50,
      ),
      refs,
    );

    assert.equal(requests[0]?.pathname, "/api/w/a%2Fb/file-exports");
    assert.equal(requests[1]?.pathname, "/api/w/a%2Fb/export-refs");

    assert.deepEqual(Object.fromEntries(requests[0]!.searchParams), {
      repo: "repo&name",
      file: "dir/a+b.ts",
      page: "2",
      pageSize: "50",
    });

    assert.equal(requests[1]?.searchParams.get("name"), "name&+");
    assert.equal(requests[1]?.searchParams.get("page"), "1");
  });

  it("rejects malformed pages, roles and positions and surfaces HTTP errors", async () => {
    let body: unknown;
    let status = 200;

    mock.method(
      globalThis,
      "fetch",
      async () => Response.json(body, { status }),
    );

    for (const row of [
      { repo: "app", file: "a.ts", line: 0, role: "call" },
      { repo: "app", file: "a.ts", line: 2.5, role: "call" },
      { repo: "app", file: "a.ts", line: 1, role: "decl" },
    ]) {
      body = { items: [row], total: 1, page: 0, pageSize: 50 };

      await assert.rejects(
        fetchExportRefs(
          "world",
          "app",
          "a.ts",
          "foo",
          0,
          50,
        ),
        /срез не разобран/,
      );
    }

    body = {
      items: [{ name: "foo", line: 1 }],
      total: 1,
      page: 0,
      pageSize: 50,
    };

    await assert.rejects(
      fetchFileExports(
        "world",
        "app",
        "a.ts",
        0,
        50,
      ),
      /срез не разобран/,
    );

    body = { items: [], page: 0, pageSize: 50 };

    await assert.rejects(
      fetchFileExports(
        "world",
        "app",
        "a.ts",
        0,
        50,
      ),
      /срез не разобран/,
    );

    status = 500;
    body = { message: "read failed" };

    await assert.rejects(
      fetchExportRefs(
        "world",
        "app",
        "a.ts",
        "foo",
        0,
        50,
      ),
      /read failed/,
    );
  });
});
