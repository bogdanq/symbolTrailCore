import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { FileEdgeRow } from "@/api/files/types";
import { createReactHarness } from "@/shared/test/react";

function edge(id: number): FileEdgeRow {
  return {
    id,
    fromRepo: "app",
    fromFile: "source.ts",
    toRepo: "other",
    toFile: "barrel.ts",
    kind: "reexport",
    line: 4,
    namesTotal: 52,
    namesCursor: `after-${id}`,
    names: Array.from({ length: 50 }, (_, index) => ({
      ord: index * 3,
      name: index < 2 ? "same" : `name${index}`,
      line: index === 0 ? null : index + 10,
      declaration: { file: "decl.ts", line: index + 100 },
    })),
  };
}

async function mount(direction: "in" | "out" = "out") {
  const h = await createReactHarness();
  const { FileEdges } = await import("../components/file-edges");
  const { edgeModels } = await import("../utils/edge-model");
  let world = "workspace";
  let rows = [edge(1), edge(2)];
  let search = new URLSearchParams();

  function Probe() {
    search = h.router.useSearchParams()[0];

    return h.React.createElement(FileEdges, {
      model: {
        status: "ready",
        error: null,
        onRetry: () => {},
        list: edgeModels(
          world,
          "app",
          direction,
          rows,
        ),
        total: rows.length,
        page: 0,
        pageSize: 50,
        onPage: () => {},
      },
    });
  }

  async function render(nextWorld = world, nextRows = rows) {
    world = nextWorld;
    rows = nextRows;

    await h.render(
      h.React.createElement(
        h.router.MemoryRouter,
        {
          initialEntries: ["/file?inPage=1&outPage=2&line=7&node=chosen"],
          future: { v7_startTransition: true, v7_relativeSplatPath: true },
        },
        h.React.createElement(Probe),
      ),
    );
  }

  await render();

  return {
    ...h,
    render,
    search: () => search,
    cards: () => [...h.container.querySelectorAll("li")],
  };
}

describe("edge name continuation in FileEdges and EdgeCard", () => {
  it("shows first bounded names without requests, preserves errors and retries independently", async () => {
    const requests: URL[] = [];
    let fail = true;
    let finishSecond: ((response: Response) => void) | undefined;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(url);

        if (url.searchParams.get("edgeId") === "2") {
          return await new Promise<Response>((resolve) => {
            finishSecond = resolve;
          });
        }

        if (fail)
          return new Response(JSON.stringify({ message: "next failed" }), {
            status: 500,
          });

        return new Response(
          JSON.stringify({
            items: [
              {
                ord: 150,
                name: "same",
                line: 200,
                declaration: { file: "far.ts", line: 400 },
              },
              { ord: 180, name: "last", line: null, declaration: null },
            ],
            nextCursor: null,
          }),
        );
      },
    );

    const h = await mount();

    try {
      assert.equal(requests.length, 0);
      const first = h.cards()[0];
      const second = h.cards()[1];
      assert.ok(first && second);
      assert.equal(first.querySelectorAll("a").length, 51);

      assert.equal(
        first.querySelector("a")?.getAttribute("href"),
        "/w/workspace/r/other/f/barrel.ts",
      );

      const moreFirst = first.querySelector("button");
      const moreSecond = second.querySelector("button");
      assert.ok(moreFirst && moreSecond);

      await h.React.act(async () => moreFirst.click());

      await h.waitFor(
        () => first.textContent?.includes("next failed") === true,
      );

      assert.equal(first.querySelectorAll("a").length, 51);
      assert.equal(second.textContent?.includes("next failed"), false);

      await h.React.act(async () => moreSecond.click());
      await h.waitFor(() => second.querySelector("button")?.disabled === true);
      fail = false;
      const retry = first.querySelector("button");
      assert.ok(retry);
      assert.equal(retry.textContent, "повторить");
      await h.React.act(async () => retry.click());
      await h.waitFor(() => first.querySelector("button") === null);
      assert.equal(first.querySelectorAll("a").length, 52);

      assert.equal(
        first.querySelectorAll("a")[51]?.getAttribute("href"),
        "/w/workspace/r/other/f/far.ts?line=400",
      );

      assert.equal(first.textContent?.includes("next failed"), false);
      assert.equal(second.querySelector("button")?.disabled, true);

      assert.equal(
        h.search().toString(),
        "inPage=1&outPage=2&line=7&node=chosen",
      );

      assert.equal(requests[0]?.searchParams.get("cursor"), "after-1");
      assert.equal(requests[2]?.searchParams.get("cursor"), "after-1");

      assert.ok(
        requests.every(
          (url) => url.pathname === "/api/w/workspace/file-edge-names",
        ),
      );

      await h.React.act(async () =>
        finishSecond?.(
          new Response(JSON.stringify({ items: [], nextCursor: null })),
        ),
      );

      await h.waitFor(() => second.querySelector("button") === null);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("keeps repeated incoming names on their own source lines including a null fallback", async () => {
    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(
          JSON.stringify({
            items: [
              {
                ord: 150,
                name: "same",
                line: 200,
                declaration: { file: "far.ts", line: 400 },
              },
            ],
            nextCursor: null,
          }),
        ),
    );

    const h = await mount("in");

    try {
      const first = h.cards()[0];
      assert.ok(first);

      const links = [...first.querySelectorAll("a")].filter((link) =>
        link.textContent?.includes("same"),
      );

      assert.deepEqual(
        links.map((link) => link.getAttribute("href")),
        [
          "/w/workspace/r/app/f/source.ts?line=4",
          "/w/workspace/r/app/f/source.ts?line=11",
        ],
      );

      const more = first.querySelector("button");
      assert.ok(more);

      await h.React.act(async () => {
        more.click();
        more.click();
      });

      await h.waitFor(() => first.querySelector("button") === null);
      assert.equal(fetchMock.mock.callCount(), 1);

      const repeated = [...first.querySelectorAll("a")].filter((link) =>
        link.textContent?.includes("same"),
      );

      assert.equal(repeated.length, 3);

      assert.equal(
        repeated[2]?.getAttribute("href"),
        "/w/workspace/r/app/f/source.ts?line=200",
      );
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("isolates world switches, in-flight old responses and changed first portions for the same id", async () => {
    let finishOld: ((response: Response) => void) | undefined;
    let calls = 0;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async () => {
        calls += 1;

        return await new Promise<Response>((resolve) => {
          finishOld = resolve;
        });
      },
    );

    const h = await mount();

    try {
      const more = h.cards()[0]?.querySelector("button");
      assert.ok(more);
      await h.React.act(async () => more.click());
      await h.waitFor(() => calls === 1);
      const changed = edge(1);

      changed.names = [
        { ord: 0, name: "newWorld", line: null, declaration: null },
      ];

      changed.namesTotal = 1;
      changed.namesCursor = null;
      await h.render("another", [changed]);
      assert.equal(h.cards()[0]?.textContent?.includes("newWorld"), true);
      assert.equal(h.cards()[0]?.textContent?.includes("same"), false);
      assert.equal(h.cards()[0]?.querySelector("button"), null);

      await h.React.act(async () =>
        finishOld?.(
          new Response(
            JSON.stringify({
              items: [
                { ord: 150, name: "oldLate", line: null, declaration: null },
              ],
              nextCursor: null,
            }),
          ),
        ),
      );

      assert.equal(h.cards()[0]?.textContent?.includes("oldLate"), false);

      const updated = {
        ...changed,
        names: [
          {
            ...changed.names[0]!,
            name: "newSnapshot",
            declaration: { file: "barrel.ts", line: 31 },
          },
        ],
        namesTotal: 2,
        namesCursor: "updated",
      };

      await h.render("another", [updated]);
      assert.equal(h.cards()[0]?.textContent?.includes("newSnapshot"), true);
      assert.equal(h.cards()[0]?.textContent?.includes("newWorld"), false);

      assert.equal(
        h.cards()[0]?.querySelector("button")?.textContent,
        "показать ещё",
      );

      assert.equal(
        h.cards()[0]?.querySelector("a")?.getAttribute("href"),
        "/w/another/r/other/f/barrel.ts",
      );

      assert.equal(calls, 1);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });
});
