import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { FileEdgeRow } from "@/api/files/types";
import { createReactHarness } from "@/shared/test/react";

function edge(id: number, fromRepo = "app", toRepo = "app"): FileEdgeRow {
  return {
    id,
    fromRepo,
    fromFile: "source.ts",
    toRepo,
    toFile: "barrel.ts",
    kind: "reexport",
    line: 4,
    namesTotal: 1,
    namesCursor: null,
    names: [
      {
        ord: 0,
        name: "foo",
        line: 7,
        declaration: { file: "decl.ts", line: 91 },
      },
    ],
  };
}

async function mount(entry: string) {
  const h = await createReactHarness();
  const { useFileEdges } = await import("./use-file-edges");
  const { FileEdges } = await import("../components/file-edges");
  let value: ReturnType<typeof useFileEdges>;
  let search = new URLSearchParams();

  function Probe() {
    value = useFileEdges(
      "workspace",
      "app",
      "source.ts",
      true,
    );

    search = h.router.useSearchParams()[0];

    return h.React.createElement(
      "div",
      null,
      h.React.createElement(
        "section",
        { "data-direction": "in" },
        h.React.createElement(FileEdges, { model: value.importers }),
      ),
      h.React.createElement(
        "section",
        { "data-direction": "out" },
        h.React.createElement(FileEdges, { model: value.targets }),
      ),
    );
  }

  await h.render(
    h.React.createElement(
      h.router.MemoryRouter,
      {
        initialEntries: [entry],
        future: { v7_startTransition: true, v7_relativeSplatPath: true },
      },
      h.React.createElement(Probe),
    ),
  );

  return { ...h, read: () => value, search: () => search };
}

describe("independent file edge columns", () => {
  it("keeps the other direction ready across pending, errors, page changes and retry", async () => {
    const requests: URL[] = [];
    let finishIncoming: ((response: Response) => void) | undefined;
    let incomingFails = true;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(url);
        const page = Number(url.searchParams.get("page"));

        if (url.searchParams.get("direction") === "in") {
          if (incomingFails) {
            return await new Promise<Response>((resolve) => {
              finishIncoming = resolve;
            });
          }

          return new Response(
            JSON.stringify({ items: [], total: 0, page, pageSize: 50 }),
          );
        }

        return new Response(
          JSON.stringify({
            items: [edge(page + 1)],
            total: 51,
            page,
            pageSize: 50,
          }),
        );
      },
    );

    const h = await mount("/file?line=7");

    try {
      await h.waitFor(() => h.read().targets.status === "ready");
      assert.equal(h.read().importers.status, "pending");
      const outgoing = h.container.querySelector('[data-direction="out"]');
      assert.ok(outgoing);
      assert.ok(outgoing.textContent?.includes("barrel.ts"));

      assert.equal(
        outgoing.querySelectorAll("a")[0]?.getAttribute("href"),
        "/w/workspace/r/app/f/barrel.ts",
      );

      assert.equal(
        outgoing.querySelectorAll("a")[1]?.getAttribute("href"),
        "/w/workspace/r/app/f/decl.ts?line=91",
      );

      await h.React.act(async () =>
        finishIncoming?.(
          new Response(JSON.stringify({ message: "incoming failed" }), {
            status: 500,
          }),
        ),
      );

      await h.waitFor(() => h.read().importers.status === "error");

      assert.ok(
        h.container
          .querySelector('[data-direction="in"]')
          ?.textContent?.includes("incoming failed"),
      );

      assert.equal(h.read().targets.status, "ready");

      const next = [...outgoing.querySelectorAll("button")].find(
        (button) => button.textContent === "дальше",
      );

      assert.ok(next);
      await h.React.act(async () => next.click());

      await h.waitFor(
        () =>
          h.read().targets.status === "ready" && h.read().targets.page === 1,
      );

      assert.equal(h.read().importers.status, "error");
      assert.equal(h.search().get("outPage"), "1");
      assert.equal(h.search().get("line"), "7");
      assert.equal(h.search().has("inPage"), false);
      incomingFails = false;
      const retry = h.container.querySelector('[data-direction="in"] button');
      assert.ok(retry);

      await h.React.act(async () =>
        retry.dispatchEvent(
          new h.window.MouseEvent("click", { bubbles: true }),
        ),
      );

      await h.waitFor(() => h.read().importers.status === "empty");

      assert.equal(
        h.container.querySelector('[data-direction="in"]')?.textContent,
        "нет",
      );

      assert.equal(
        requests.filter((url) => url.searchParams.get("direction") === "out")
          .length,
        2,
      );

      assert.equal(
        requests.every((url) => url.pathname === "/api/w/workspace/file-edges"),
        true,
      );

      assert.equal(
        requests.every(
          (url) =>
            url.searchParams.get("repo") === "app" &&
            url.searchParams.get("file") === "source.ts",
        ),
        true,
      );
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("recovers both expired URL pages without losing unrelated parameters", async () => {
    const requests: string[] = [];

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        const direction = url.searchParams.get("direction");
        const page = Number(url.searchParams.get("page"));
        requests.push(`${direction}:${page}`);

        return new Response(
          JSON.stringify({
            items: page === 0 ? [edge(direction === "in" ? 1 : 2)] : [],
            total: 1,
            page,
            pageSize: 50,
          }),
        );
      },
    );

    const h = await mount("/file?inPage=99&outPage=99&line=7&node=selected");

    try {
      await h.waitFor(
        () =>
          h.read().targets.status === "ready" &&
          h.read().importers.status === "ready",
      );

      assert.equal(h.search().has("inPage"), false);
      assert.equal(h.search().has("outPage"), false);
      assert.equal(h.search().get("line"), "7");
      assert.equal(h.search().get("node"), "selected");

      assert.deepEqual([...requests].sort(), [
        "in:0",
        "in:99",
        "out:0",
        "out:99",
      ]);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("preserves cross-repo source lines, declaration links and stable edge keys", async () => {
    const first = edge(
      101,
      "other",
      "app",
    );

    const second = edge(
      102,
      "app",
      "other",
    );

    second.names[0] = {
      ord: 0,
      name: "foo",
      line: null,
      declaration: { file: "barrel.ts", line: 31 },
    };

    const absent = edge(
      103,
      "app",
      "missing",
    );

    absent.names[0] = { ord: 0, name: "foo", line: null, declaration: null };

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");

        const items =
          url.searchParams.get("direction") === "in"
            ? [first]
            : [second, absent];

        return new Response(
          JSON.stringify({ items, total: items.length, page: 0, pageSize: 50 }),
        );
      },
    );

    const h = await mount("/file");

    try {
      await h.waitFor(
        () =>
          h.read().importers.status === "ready" &&
          h.read().targets.status === "ready",
      );

      const incoming = h.container.querySelector('[data-direction="in"]');
      assert.ok(incoming);
      assert.ok(incoming.textContent?.includes("other"));

      assert.equal(
        incoming.querySelectorAll("a")[0]?.getAttribute("href"),
        "/w/workspace/r/other/f/source.ts?line=4",
      );

      assert.equal(
        incoming.querySelectorAll("a")[2]?.getAttribute("href"),
        "/w/workspace/r/other/f/source.ts?line=7",
      );

      const outgoing = h.container.querySelector('[data-direction="out"]');

      assert.equal(
        outgoing?.querySelectorAll("a")[0]?.getAttribute("href"),
        "/w/workspace/r/other/f/barrel.ts?line=31",
      );

      assert.equal(
        outgoing?.querySelectorAll("a")[2]?.getAttribute("href"),
        "/w/workspace/r/missing/f/barrel.ts",
      );

      assert.equal(h.read().targets.list.groups[0]?.edges[0]?.id, 102);

      assert.equal(
        outgoing?.querySelectorAll("li")[1]?.querySelectorAll("a").length,
        1,
      );
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });
});
