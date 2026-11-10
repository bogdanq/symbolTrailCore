import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { FileHead } from "@/api/files/types";
import type { ExportRefsState } from "./export-refs";
import { createReactHarness } from "@/shared/test/react";

const file: FileHead = {
  repo: "app",
  id: "a.js",
  absPath: "/app/a.js",
  size: null,
};

function names(page = 0, total = 55) {
  const start = page * 50;

  const items = Array.from(
    { length: Math.min(50, Math.max(0, total - start)) },
    (_, index) => ({
      name:
        start + index === 0
          ? "foo"
          : start + index === 1
            ? "bar"
            : `name${start + index}`,
      file: "decl.js",
      line: index + 10,
    }),
  );

  return { items, total, page, pageSize: 50 };
}

function refs(page = 0, total = 55, label = "caller.js") {
  const start = page * 50;

  const items = Array.from(
    { length: Math.min(50, Math.max(0, total - start)) },
    (_, index) => ({
      repo: "other",
      file: label,
      line: start + index + 1,
      role: "call",
    }),
  );

  return { items, total, page, pageSize: 50 };
}

async function setup() {
  const h = await createReactHarness();
  const { useExportRefs } = await import("./export-refs");
  const { ExportRefs } = await import("../components/export-refs");
  let current: ExportRefsState;
  let search = "";

  function Probe({
    world,
    selectedFile,
  }: {
    world: string;
    selectedFile?: FileHead;
  }) {
    current = useExportRefs(world, selectedFile);
    search = h.router.useSearchParams()[0].toString();

    return selectedFile
      ? h.React.createElement(ExportRefs, { world, model: current })
      : null;
  }

  async function render(
    world = "workspace",
    selectedFile: FileHead | null = file,
  ) {
    await h.render(
      h.React.createElement(
        h.router.MemoryRouter,
        {
          initialEntries: ["/file?line=7&node=chosen&inPage=2"],
          future: { v7_startTransition: true, v7_relativeSplatPath: true },
        },
        h.React.createElement(Probe, {
          world,
          selectedFile: selectedFile ?? undefined,
        }),
      ),
    );
  }

  function section(label: string) {
    const element = h.container.querySelector(`section[aria-label='${label}']`);
    assert.ok(element, label);

    return element;
  }

  function button(label: string, area = "экспорты файла") {
    const element = [...section(area).querySelectorAll("button")].find(
      (item) => item.textContent === label,
    );

    assert.ok(element, `missing button ${label}`);

    return element;
  }

  return {
    ...h,
    render,
    section,
    button,
    read: () => current,
    search: () => search,
  };
}

describe("export reference requests", () => {
  it("waits for an export selection and stops requesting after it closes", async () => {
    const requests: URL[] = [];

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(url);

        return Response.json(
          url.pathname.endsWith("/file-exports") ? names(0, 1) : refs(0, 1),
        );
      },
    );

    const h = await setup();

    try {
      await h.render("workspace", null);
      assert.equal(requests.length, 0);
      await h.render("workspace", { ...file, id: "" });
      assert.equal(requests.length, 0);
      await h.render();
      await h.waitFor(() => h.read().names.status === "success");

      assert.deepEqual(
        requests.map((url) => url.pathname),
        ["/api/w/workspace/file-exports"],
      );

      assert.equal(h.read().selected, null);
      await h.React.act(async () => h.button("foo").click());
      await h.waitFor(() => h.read().refs.status === "success");
      assert.equal(h.read().selected, "foo");

      assert.deepEqual(h.read().refs.items, [
        { repo: "other", file: "caller.js", line: 1, role: "call" },
      ]);

      assert.equal(
        h
          .section("использования экспорта")
          .querySelector("a")
          ?.getAttribute("href"),
        "/w/workspace/r/other/f/caller.js?line=1",
      );

      assert.equal(h.button("foo").title, "decl.js:10");
      await h.React.act(async () => h.button("foo").click());
      assert.equal(h.read().selected, null);

      await h.React.act(async () =>
        h.client.invalidateQueries({ queryKey: ["slices", "export-refs"] }),
      );

      assert.equal(requests.length, 2);
      await h.render("workspace", { ...file, id: "" });
      await h.React.act(async () => h.client.invalidateQueries());
      assert.equal(requests.length, 2);

      assert.ok(
        requests.every((url) =>
          /\/(file-exports|export-refs)$/.test(url.pathname),
        ),
      );
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("pages both lists independently, retries failures and resets usages when the export changes", async () => {
    const requests: URL[] = [];
    let failNext = true;
    let finishNext: ((value: Response) => void) | undefined;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(url);
        const page = Number(url.searchParams.get("page"));

        if (url.pathname.endsWith("/file-exports"))
          return Response.json(names(page));

        if (page === 1 && failNext) {
          return await new Promise<Response>((resolve) => {
            finishNext = resolve;
          });
        }

        return Response.json(
          refs(page, url.searchParams.get("name") === "bar" ? 0 : 55),
        );
      },
    );

    const h = await setup();

    try {
      await h.render();
      await h.waitFor(() => h.read().names.status === "success");

      assert.equal(
        h.section("экспорты файла").textContent?.includes("(55)"),
        true,
      );

      await h.React.act(async () => h.button("foo").click());
      await h.waitFor(() => h.read().refs.status === "success");

      await h.React.act(async () =>
        h.button("дальше", "использования экспорта").click(),
      );

      await h.waitFor(() => h.read().refs.status === "pending");
      assert.equal(h.read().names.status, "success");
      assert.ok(h.button("bar"));

      await h.React.act(async () =>
        finishNext?.(
          Response.json({ message: "refs failed" }, { status: 500 }),
        ),
      );

      await h.waitFor(() => h.read().refs.status === "error");

      assert.ok(
        h
          .section("использования экспорта")
          .textContent?.includes("refs failed"),
      );

      failNext = false;

      await h.React.act(async () =>
        h.button("повторить", "использования экспорта").click(),
      );

      await h.waitFor(() => h.read().refs.status === "success");
      assert.equal(h.read().refs.items.length, 5);
      assert.equal(h.read().refs.total, 55);

      const refsRequests = requests.filter((url) =>
        url.pathname.endsWith("/export-refs"),
      ).length;

      await h.React.act(async () => h.button("дальше").click());
      await h.waitFor(() => h.read().names.status === "success");
      assert.equal(h.read().names.items.length, 5);
      assert.equal(h.read().refs.page, 1);
      assert.equal(h.read().selected, "foo");

      assert.equal(
        requests.filter((url) => url.pathname.endsWith("/export-refs")).length,
        refsRequests,
      );

      await h.React.act(async () => h.button("назад").click());
      await h.React.act(async () => h.button("bar").click());
      await h.waitFor(() => h.read().refs.status === "success");
      assert.equal(h.read().refs.page, 0);
      assert.equal(h.read().refs.total, 0);

      assert.ok(
        h.section("использования экспорта").textContent?.includes("нет"),
      );

      assert.equal(requests.at(-1)?.searchParams.get("name"), "bar");
      assert.equal(requests.at(-1)?.searchParams.get("page"), "0");
      assert.equal(h.search(), "line=7&node=chosen&inPage=2");
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("clears a selection when the same file is opened in another world and isolates late responses", async () => {
    const requests: URL[] = [];
    let finishOld: ((value: Response) => void) | undefined;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(url);

        if (url.pathname.endsWith("/file-exports"))
          return Response.json(names(Number(url.searchParams.get("page"))));

        return await new Promise<Response>((resolve) => {
          finishOld = resolve;
        });
      },
    );

    const h = await setup();

    try {
      await h.render();
      await h.waitFor(() => h.read().names.status === "success");
      await h.React.act(async () => h.read().names.onPage(1));
      await h.waitFor(() => h.read().names.status === "success");
      await h.React.act(async () => h.button("name50").click());

      await h.waitFor(() =>
        requests.some((url) => url.pathname.endsWith("/export-refs")),
      );

      for (const [world, next] of [
        ["another", file],
        ["another", { ...file, repo: "other" }],
        ["another", { ...file, repo: "other", id: "b.js" }],
      ] as const) {
        await h.render(world, next);
        await h.waitFor(() => h.read().names.status === "success");
        assert.equal(h.read().selected, null);
        assert.equal(h.read().names.page, 0);
        assert.equal(h.read().refs.page, 0);
      }

      await h.React.act(async () =>
        finishOld?.(
          Response.json(
            refs(
              0,
              1,
              "old-late.js",
            ),
          ),
        ),
      );

      assert.equal(h.container.textContent?.includes("old-late.js"), false);

      assert.equal(
        requests.filter((url) => url.pathname.endsWith("/export-refs")).length,
        1,
      );

      await h.render();
      assert.equal(h.read().selected, null);
      assert.equal(h.read().names.page, 0);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("recovers both expired pages and refreshes cached destinations independently", async () => {
    const requests: string[] = [];
    const shrunk = new Set<string>();

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        const kind = url.pathname.endsWith("/file-exports") ? "names" : "refs";
        const page = Number(url.searchParams.get("page"));
        requests.push(`${kind}:${page}`);

        if (page === 1) shrunk.add(kind);

        const result =
          kind === "names"
            ? names(page, shrunk.has(kind) ? 1 : 55)
            : refs(page, shrunk.has(kind) ? 0 : 55);

        return Response.json(result);
      },
    );

    const h = await setup();

    try {
      await h.render();
      await h.waitFor(() => h.read().names.status === "success");
      await h.React.act(async () => h.button("foo").click());
      await h.waitFor(() => h.read().refs.status === "success");

      await h.React.act(async () => {
        h.read().names.onPage(1);
        h.read().refs.onPage(1);
      });

      await h.waitFor(
        () =>
          h.read().names.total === 1 &&
          h.read().refs.total === 0 &&
          h.read().names.page === 0 &&
          h.read().refs.page === 0,
      );

      assert.deepEqual(
        requests.filter((item) => item.startsWith("names")),
        ["names:0", "names:1", "names:0"],
      );

      assert.deepEqual(
        requests.filter((item) => item.startsWith("refs")),
        ["refs:0", "refs:1", "refs:0"],
      );

      assert.equal(h.read().selected, "foo");
      assert.equal(h.search(), "line=7&node=chosen&inPage=2");
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("retries an export-page error and renders a valid empty list", async () => {
    let fail = true;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async () =>
        fail
          ? Response.json({ message: "exports failed" }, { status: 500 })
          : Response.json(names(0, 0)),
    );

    const h = await setup();

    try {
      await h.render();
      await h.waitFor(() => h.read().names.status === "error");
      assert.ok(h.container.textContent?.includes("exports failed"));
      fail = false;
      await h.React.act(async () => h.button("повторить").click());
      await h.waitFor(() => h.read().names.status === "success");

      assert.equal(
        h.section("экспорты файла").textContent?.includes("(0)"),
        true,
      );

      assert.equal(
        h.section("экспорты файла").textContent?.includes("нет"),
        true,
      );

      assert.equal(
        h.section("экспорты файла").querySelectorAll("button").length,
        0,
      );
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });
});
