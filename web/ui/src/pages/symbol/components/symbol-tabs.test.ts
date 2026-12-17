import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { createReactHarness } from "@/shared/test/react";

it("loads only the active symbol tab, pages commits before issues, retries issues and keeps no-vector text", async () => {
  const h = await createReactHarness();
  const requests: URL[] = [];
  let issueAttempts = 0;

  const fetchMock = mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request) => {
      const url = new URL(String(input), "http://localhost");
      requests.push(url);

      if (url.pathname.endsWith("commit-issues")) {
        issueAttempts += 1;

        if (issueAttempts === 1)
          return Response.json({ message: "issues failed" }, { status: 500 });

        return Response.json({ items: ["ISSUE-3"], nextCursor: null });
      }

      if (url.pathname.endsWith("symbol-commits")) {
        const page = Number(url.searchParams.get("page"));

        return Response.json({
          items: [
            {
              sha: page === 0 ? "first" : "second",
              author: "A",
              at: "today",
              message: "message",
              issues: page === 0 ? ["ISSUE-1", "ISSUE-2"] : [],
              nextCursor: page === 0 ? "ISSUE-2" : null,
            },
          ],
          total: 51,
          page,
          pageSize: 50,
        });
      }

      if (url.pathname.endsWith("symbol-similar"))
        return Response.json({
          items: [],
          total: 0,
          page: 0,
          pageSize: 50,
          hasVector: false,
        });

      return Response.json({
        items: [],
        total: 0,
        possibleTotal: 0,
        page: 0,
        pageSize: 50,
        roleCounts: { decl: 0, type: 0, ref: 0, call: 0 },
      });
    },
  );

  try {
    const { SymbolTabs } = await import("./symbol-tabs");

    await h.render(
      h.React.createElement(
        h.router.MemoryRouter,
        { future: { v7_startTransition: true, v7_relativeSplatPath: true } },
        h.React.createElement(SymbolTabs, {
          body: {
            world: "world",
            repo: "app",
            decl: {
              repo: "app",
              file: "a.js",
              symbol: "foo",
              name: "foo",
              line: 1,
              role: "decl",
              originFile: null,
              originSymbol: null,
              originRepo: null,
              lineStart: 1,
              lineEnd: 1,
            },
          },
        }),
      ),
    );

    await h.waitFor(
      () => h.container.textContent?.includes("мест нет") === true,
    );

    assert.deepEqual(
      requests.map((url) => url.pathname),
      ["/api/w/world/symbol-places"],
    );

    const click = async (text: string) => {
      const button = [...h.container.querySelectorAll("button")].find(
        (item) => item.textContent?.trim() === text,
      );

      assert.ok(button, text);
      await h.React.act(async () => button.click());
    };

    await click("Коммиты");
    await h.waitFor(() => h.container.textContent?.includes("first") === true);

    assert.equal(
      requests.filter((url) => url.pathname.endsWith("commit-issues")).length,
      0,
    );

    await click("показать ещё задачи");

    await h.waitFor(
      () => h.container.textContent?.includes("issues failed") === true,
    );

    assert.ok(h.container.textContent?.includes("ISSUE-1"));
    await click("повторить");

    await h.waitFor(
      () => h.container.textContent?.includes("ISSUE-3") === true,
    );

    assert.deepEqual(
      requests
        .filter((url) => url.pathname.endsWith("commit-issues"))
        .map((url) => url.searchParams.get("cursor")),
      ["ISSUE-2", "ISSUE-2"],
    );

    await click("дальше");
    await h.waitFor(() => h.container.textContent?.includes("second") === true);
    assert.equal(requests.at(-1)?.searchParams.get("page"), "1");
    await click("Похожие по смыслу");

    await h.waitFor(
      () => h.container.textContent?.includes("вектора нет") === true,
    );

    assert.equal(
      requests.filter((url) => url.pathname.endsWith("symbol-similar")).length,
      1,
    );
  }

  finally {
    fetchMock.mock.restore();
    await h.close();
  }
});
