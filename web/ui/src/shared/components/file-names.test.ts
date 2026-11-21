import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { FileNameRow } from "@/api/files/types";
import { createReactHarness } from "@/shared/test/react";

function row(index: number): FileNameRow {
  return {
    edgeId: 1,
    ord: index * 3,
    name: index === 0 ? "*" : `name${index}`,
    targetRepo: "other",
    targetFile: "lib/index.ts",
    kind: "reexport",
  };
}

async function mount() {
  const h = await createReactHarness();
  const { FileBody } = await import("./file-body");
  const opened: string[] = [];
  let search = "";

  function Probe({
    world,
    repo,
    file,
  }: {
    world: string;
    repo: string;
    file: string;
  }) {
    search = h.router.useSearchParams()[0].toString();

    return h.React.createElement(
      FileBody,
      {
        world,
        file: {
          repo,
          id: file,
          absPath: `/${repo}/${file}`,
          size: null,
          in: [],
          out: [],
          exports: {},
        },
        openHref: "/details",
        heat: undefined,
        heatPending: false,
        heatNote: "",
        fanIn: 0,
        fanInPending: false,
        fanInNote: "",
        source: undefined,
        sourcePending: false,
        sourceNote: "",
        onOpen: (node: string) => opened.push(node),
      },
      h.React.createElement(
        "p",
        null,
        "export section",
      ),
    );
  }

  async function render(world = "workspace", repo = "app", file = "source.ts") {
    await h.render(
      h.React.createElement(
        h.router.MemoryRouter,
        {
          initialEntries: ["/file?line=7&node=selected&inPage=2"],
          future: { v7_startTransition: true, v7_relativeSplatPath: true },
        },
        h.React.createElement(Probe, { world, repo, file }),
      ),
    );
  }

  await render();

  function section() {
    const element = h.container.querySelector(
      "section[aria-label='импортируемые имена']",
    );

    assert.ok(element);

    return element;
  }

  function button(label: string) {
    const element = [...section().querySelectorAll("button")].find(
      (item) => item.textContent === label,
    );

    assert.ok(element, `missing button ${label}`);

    return element;
  }

  return { ...h, render, section, button, opened, search: () => search };
}

describe("FileBody server name pages", () => {
  it("shows totals, independent page errors and retry, and opens cross-repo targets", async () => {
    const requests: URL[] = [];
    let finishFirst: ((value: Response) => void) | undefined;
    let failNext = true;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(url);

        if (url.searchParams.get("page") === "0") {
          return await new Promise<Response>((resolve) => {
            finishFirst = resolve;
          });
        }

        if (failNext)
          return Response.json(
            { message: "names unavailable" },
            { status: 500 },
          );

        return Response.json({
          items: Array.from({ length: 5 }, (_, index) => row(index + 50)),
          total: 55,
          page: 1,
          pageSize: 50,
        });
      },
    );

    const h = await mount();

    try {
      assert.equal(h.section().querySelectorAll("button").length, 0);
      assert.ok(h.container.textContent?.includes("export section"));

      await h.React.act(async () =>
        finishFirst?.(
          Response.json({
            items: Array.from({ length: 50 }, (_, index) => row(index)),
            total: 55,
            page: 0,
            pageSize: 50,
          }),
        ),
      );

      await h.waitFor(() => h.section().textContent?.includes("(55)") === true);
      assert.equal(h.section().querySelectorAll("button").length, 52);
      await h.React.act(async () => h.button("lib").click());
      assert.deepEqual(h.opened, ["other:lib/index.ts"]);
      await h.React.act(async () => h.button("дальше").click());

      await h.waitFor(
        () => h.section().textContent?.includes("names unavailable") === true,
      );

      assert.ok(h.container.textContent?.includes("export section"));
      failNext = false;
      await h.React.act(async () => h.button("повторить").click());

      await h.waitFor(
        () => h.section().textContent?.includes("name54") === true,
      );

      assert.equal(h.section().querySelectorAll("button").length, 7);
      assert.equal(h.section().textContent?.includes("name49"), false);
      assert.equal(h.section().textContent?.includes("(55)"), true);
      assert.equal(h.search(), "line=7&node=selected&inPage=2");

      assert.deepEqual(
        requests.map((url) => url.searchParams.get("page")),
        ["0", "1", "1"],
      );

      assert.ok(
        requests.every(
          (url) =>
            url.pathname === "/api/w/workspace/file-names" &&
            url.searchParams.get("repo") === "app" &&
            url.searchParams.get("file") === "source.ts" &&
            url.searchParams.get("pageSize") === "50",
        ),
      );
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("resets pages for another file, repo and world and isolates a late old response", async () => {
    const requests: URL[] = [];
    let finishOld: ((value: Response) => void) | undefined;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(url);

        if (url.searchParams.get("page") === "1") {
          return await new Promise<Response>((resolve) => {
            finishOld = resolve;
          });
        }

        return Response.json({
          items: [row(0)],
          total: 55,
          page: 0,
          pageSize: 50,
        });
      },
    );

    const h = await mount();

    try {
      await h.waitFor(() => h.section().textContent?.includes("(55)") === true);
      await h.React.act(async () => h.button("дальше").click());
      await h.waitFor(() => requests.length === 2);

      for (const [world, repo, file] of [
        ["workspace", "app", "next.ts"],
        ["workspace", "other", "next.ts"],
        ["another", "other", "next.ts"],
      ]) {
        await h.render(
          world,
          repo,
          file,
        );

        await h.waitFor(
          () => h.section().textContent?.includes("(55)") === true,
        );

        assert.equal(h.section().textContent?.includes("1 / 2"), true);
        assert.equal(requests.at(-1)?.searchParams.get("page"), "0");
      }

      await h.React.act(async () =>
        finishOld?.(
          Response.json({
            items: [{ ...row(50), name: "oldLate" }],
            total: 55,
            page: 1,
            pageSize: 50,
          }),
        ),
      );

      assert.equal(h.section().textContent?.includes("oldLate"), false);
      assert.equal(h.search(), "line=7&node=selected&inPage=2");
      assert.equal(requests.length, 5);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("recovers an expired page and refreshes its cached destination, including empty results", async () => {
    const pages: string[] = [];
    let shrunk = false;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        const page = url.searchParams.get("page") ?? "";
        pages.push(page);

        if (page === "1") shrunk = true;

        return Response.json({
          items: shrunk ? [] : [row(0)],
          total: shrunk ? 0 : 51,
          page: Number(page),
          pageSize: 50,
        });
      },
    );

    const h = await mount();

    try {
      await h.waitFor(() => h.section().textContent?.includes("(51)") === true);
      await h.React.act(async () => h.button("дальше").click());
      await h.waitFor(() => h.section().textContent?.includes("(0)") === true);
      assert.deepEqual(pages, ["0", "1", "0"]);
      assert.equal(h.section().textContent?.includes("нет"), true);
      assert.equal(h.section().querySelectorAll("button").length, 0);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });
});
