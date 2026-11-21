import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, it, mock } from "node:test";
import { fetchSearch, fetchSearchSource, fetchSuggestions } from "./client";
import { readSuggestions } from "./handlers";

afterEach(() => mock.restoreAll());

describe("search API transport", () => {
  it("requires an explicit nullable cursor in suggestion responses", () => {
    const page = { items: [], emptyLabel: "", overflowNote: "" };

    for (const nextCursor of [undefined, 42, {}, []]) {
      assert.throws(
        () => readSuggestions({ ...page, nextCursor }),
        /подсказки не разобраны/,
      );
    }

    assert.equal(
      readSuggestions({ ...page, nextCursor: null }).nextCursor,
      null,
    );

    assert.equal(
      readSuggestions({ ...page, nextCursor: "opaque" }).nextCursor,
      "opaque",
    );
  });

  it("rejects malformed search results and surfaces structured server errors", async () => {
    mock.method(
      globalThis,
      "fetch",
      async () => Response.json({ groups: [] }),
    );

    const signal = new AbortController().signal;

    await assert.rejects(
      fetchSearch("q=foo", signal),
      /ответ поиска не разобран/,
    );

    mock.restoreAll();

    mock.method(
      globalThis,
      "fetch",
      async () =>
        Response.json(
          { code: "missingDb", message: "нет базы" },
          { status: 404 },
        ),
    );

    await assert.rejects(fetchSearch("q=foo", signal), {
      message: "нет базы",
      code: "missingDb",
    });
  });

  it("validates suggestions and allows an empty real source file", async () => {
    mock.method(
      globalThis,
      "fetch",
      async () =>
        Response.json({
          items: [{ kind: "file" }],
          emptyLabel: "",
          overflowNote: "",
        }),
    );

    const signal = new AbortController().signal;

    await assert.rejects(
      fetchSuggestions("kind=file", signal),
      /подсказки не разобраны/,
    );

    mock.restoreAll();
    let requested = "";

    mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        requested = String(input);

        return Response.json({
          absPath: "/root/a b.js",
          text: "",
          startLine: 1,
        });
      },
    );

    const source = await fetchSearchSource(
      "alpha",
      "web",
      "a b.js",
      signal,
    );

    assert.equal(source.text, "");

    assert.equal(
      new URL(requested, "http://local").searchParams.get("file"),
      "a b.js",
    );
  });

  it("passes Query cancellation to fetch so obsolete requests cannot update the cache", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    let aborted = false;
    let started: (() => void) | undefined;

    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });

    mock.method(
      globalThis,
      "fetch",
      async (_input: string | URL | Request, init?: RequestInit) => {
        started?.();

        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => {
              aborted = true;
              reject(new DOMException("aborted", "AbortError"));
            },
            { once: true },
          );
        });
      },
    );

    const queryKey = ["search", "results", "foo"];

    const pending = client.fetchQuery({
      queryKey,
      queryFn: ({ signal }) => fetchSearch("q=foo", signal),
    });

    const settled = pending.catch((error: unknown) => error);

    await ready;
    await client.cancelQueries({ queryKey: ["search"] });
    await settled;
    assert.equal(aborted, true);
    assert.equal(client.getQueryData(queryKey), undefined);
    client.clear();
  });
});
