import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { createReactHarness } from "@/shared/test/react";

it("loads a large repo popover only on opening and pages its contents with retry", async () => {
  const h = await createReactHarness();
  const pages: number[] = [];
  let failed = false;

  const fetchMock = mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request) => {
      const url = new URL(String(input), "http://localhost");
      const page = Number(url.searchParams.get("page"));
      pages.push(page);

      if (!failed) {
        failed = true;

        return Response.json({ message: "counts failed" }, { status: 500 });
      }

      return Response.json({
        items: [{ repo: page === 0 ? "first-repo" : "last-repo", count: 200 }],
        total: 51,
        page,
        pageSize: 50,
      });
    },
  );

  try {
    const { OverflowList } = await import("./overflow-list");

    await h.render(
      h.React.createElement(OverflowList, {
        world: "world",
        kind: "files",
        hidden: false,
        summary: "по репозиториям (51)",
        repositories: 51,
      }),
    );

    assert.deepEqual(pages, []);
    await h.React.act(async () => h.container.querySelector("button")?.click());

    await h.waitFor(
      () =>
        h.window.document.body.textContent?.includes("counts failed") === true,
    );

    const click = async (text: string) => {
      const button = [...h.window.document.querySelectorAll("button")].find(
        (item) => item.textContent?.trim() === text,
      );

      assert.ok(button, text);
      await h.React.act(async () => button.click());
    };

    await click("повторить");

    await h.waitFor(
      () =>
        h.window.document.body.textContent?.includes("first-repo: 200") ===
        true,
    );

    await click("дальше");

    await h.waitFor(
      () =>
        h.window.document.body.textContent?.includes("last-repo: 200") === true,
    );

    assert.deepEqual(pages, [0, 0, 1]);

    assert.ok(
      h.window.document.body.textContent?.includes("по репозиториям (51)"),
    );
  }

  finally {
    fetchMock.mock.restore();
    await h.close();
  }
});
