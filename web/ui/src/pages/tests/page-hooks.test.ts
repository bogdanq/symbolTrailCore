import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import type { RepoSlice } from "@/api/repos/types";
import type { WorldCatalogRow } from "@/api/worlds/types";
import { createReactHarness } from "@/shared/test/react";
import { edgeNameModels } from "@/pages/file/utils/edge-model";
import { nodeId } from "@/shared/utils/node-id";

const WORLD = "workspace";
const REPO = "app";

const world: WorldCatalogRow = {
  name: WORLD,
  dbPath: "/workspace.sqlite",
  bytes: 100,
  at: null,
  repoCount: 1,
  fileCount: 2,
  error: null,
};

const repo: RepoSlice = {
  name: REPO,
  root: "/app",
  at: "",
  headSha: null,
  files: 2,
  bytes: 100,
  shaCount: 0,
  out: [],
};

const file: FileSlice = {
  repo: REPO,
  id: "a.js",
  absPath: "/app/a.js",
  size: null,
  in: [{ from: "c.js", kind: "import", specifiers: ["foo"], line: 2 }],
  out: [{ to: "b.js", kind: "import", specifiers: ["foo"], line: 3 }],
  exports: {},
};

const target: FileSlice = {
  repo: REPO,
  id: "b.js",
  absPath: "/app/b.js",
  size: null,
  in: [],
  out: [],
  exports: { foo: { file: "b.js", line: 5 } },
};

const decl: ChainRow = {
  repo: REPO,
  file: "a.js",
  role: "decl",
  name: "foo",
  symbol: "foo",
  line: 1,
  originFile: null,
  originSymbol: null,
  originRepo: null,
  lineStart: 1,
  lineEnd: 1,
};

const declWithSignature: ChainRow = {
  ...decl,
  declKind: "function",
  signature: "function foo()",
  snippet: "function foo() {\n  return 42;\n}",
};

const firstDeclRequest = {
  page: 0,
  pageSize: 50,
  sort: "symbol",
  dir: "asc",
  hideTest: false,
  name: "",
};

const source = {
  absPath: file.absPath,
  text: "function foo() {}",
  startLine: 1,
};

async function setup() {
  const harness = await createReactHarness();
  const { client } = harness;
  client.setQueryData(["slices", "world", WORLD], world);
  client.setQueryData(["slices", "repo", WORLD, REPO], repo);
  client.setQueryData(["slices", "repos", WORLD], [repo]);
  client.setQueryData(["slices", "files", WORLD], [file, target]);

  for (const selected of [file, target]) {
    const items = Object.entries(selected.exports).map(([name, site]) => ({
      name,
      ...site,
    }));

    client.setQueryData(
      ["slices", "file-exports", WORLD, selected.repo, selected.id, 0, 50],
      { items, total: items.length, page: 0, pageSize: 50 },
    );
  }

  for (const direction of ["in", "out"]) {
    client.setQueryData(
      ["slices", "file-edges", WORLD, REPO, file.id, direction, 0, 50],
      {
        items: [
          {
            id: direction === "in" ? 1 : 2,
            fromRepo: REPO,
            fromFile: direction === "in" ? "c.js" : "a.js",
            toRepo: REPO,
            toFile: direction === "in" ? "a.js" : "b.js",
            kind: "import",
            line: direction === "in" ? 2 : 3,
            namesTotal: 1,
            namesCursor: null,
            names: [
              {
                ord: 0,
                name: "foo",
                line: null,
                declaration: { file: "b.js", line: 5 },
              },
            ],
          },
        ],
        total: 1,
        page: 0,
        pageSize: 50,
      },
    );
  }

  client.setQueryData(["slices", "file", WORLD, REPO, file.id], file);

  client.setQueryData(
    ["slices", "chain", WORLD, REPO, { file: file.id, start: 1, end: 200 }],
    [decl],
  );

  client.setQueryData(["slices", "heat", WORLD, REPO, ""], []);
  client.setQueryData(["slices", "heat", WORLD, REPO, file.id], []);

  client.setQueryData(
    ["slices", "decl", WORLD, REPO, file.id, decl.symbol],
    decl,
  );

  client.setQueryData(
    ["slices", "source", WORLD, REPO, file.id, "", null, 1, 200],
    source,
  );

  client.setQueryData(
    ["slices", "source", WORLD, REPO, file.id, "", 1, null, null],
    source,
  );

  const detail = {
    file: null,
    decl: null,
    directory: null,
    heat: null,
    fanIn: 0,
    fanOut: 0,
    testCalls: 0,
    callers: 0,
    dead: false,
  };

  client.setQueryData(["slices", "node", WORLD, REPO, file.id], {
    ...detail,
    file,
  });

  client.setQueryData(["slices", "node", WORLD, REPO, decl.symbol], {
    ...detail,
    decl,
  });

  const graph = {
    nodes: ["a.js", "b.js", "c.js"].map((id) => ({
      id: nodeId(REPO, id),
      label: id,
      type: "file",
    })),
    edges: [],
    heat: [],
    layout: "graph",
    totalNodes: 1,
    totalEdges: 0,
    cycles: 0,
  };

  for (const hideTest of [false, true]) {
    for (const kind of [
      "world-repos",
      "world-files",
      "world-cycles",
      "world-repo-cycles",
    ]) {
      client.setQueryData(
        ["slices", "graph", WORLD, { kind, hideTest }],
        graph,
      );
    }

    for (const view of ["map", "cycles", "heat"]) {
      client.setQueryData(
        [
          "slices",
          "graph",
          WORLD,
          { kind: `repo-${view}`, repo: REPO, prefix: "", hideTest },
        ],
        graph,
      );
    }
  }

  client.setQueryData(
    ["slices", "graph", WORLD, { kind: "file", repo: REPO, file: file.id }],
    graph,
  );

  client.setQueryData(
    [
      "slices",
      "graph",
      WORLD,
      { kind: "symbol", repo: REPO, file: file.id, symbol: decl.symbol },
    ],
    {
      ...graph,
      nodes: [
        {
          id: nodeId(REPO, decl.symbol),
          label: "foo",
          type: "symbol",
          depth: 0,
        },
      ],
    },
  );

  client.setQueryData(
    ["slices", "file-table", WORLD, 0, 50, "path", "asc", false, REPO, ""],
    { items: [], total: 0, page: 0, pageSize: 50 },
  );

  client.setQueryData(
    ["slices", "file-table", WORLD, 0, 50, "path", "asc", false, null, ""],
    { items: [], total: 0, page: 0, pageSize: 50 },
  );

  client.setQueryData(["slices", "node", WORLD, REPO, "dir/", ""], {
    ...detail,
    directory: { repo: REPO, path: "" },
  });

  return { ...harness, nodeFixture: detail, graphFixture: graph };
}

async function mountHook<Value>(
  harness: Awaited<ReturnType<typeof setup>>,
  path: string,
  entry: string,
  useValue: () => Value,
  renderValue?: (value: Value) => import("react").ReactNode,
) {
  const { React, router } = harness;
  let value: Value;
  let location: ReturnType<typeof router.useLocation>;

  function Probe() {
    value = useValue();
    location = router.useLocation();

    return renderValue?.(value) ?? null;
  }

  await harness.render(
    React.createElement(
      router.MemoryRouter,
      {
        initialEntries: [entry],
        future: { v7_startTransition: true, v7_relativeSplatPath: true },
      },
      React.createElement(
        router.Routes,
        null,
        React.createElement(router.Route, {
          path,
          element: React.createElement(Probe),
        }),
      ),
    ),
  );

  return {
    read: () => value,
    search: () => new URLSearchParams(location.search),
  };
}

describe("page data hooks", () => {
  for (const view of ["map", "cycles", "heat", "prefix"]) {
    it(`opens the ${view} drawer before node details arrive`, async () => {
      const h = await setup();
      const symbolSelected = view === "map" || view === "prefix";
      const id = symbolSelected ? decl.symbol : file.id;

      let finish: (response: Response) => void = () => {};

      const response = new Promise<Response>((resolve) => {
        finish = resolve;
      });

      h.client.removeQueries({
        queryKey: ["slices", "node", WORLD, REPO, id],
        exact: true,
      });

      h.client.setQueryData(
        ["slices", "file-names", WORLD, REPO, file.id, 0, 50],
        { items: [], total: 0, page: 0, pageSize: 50 },
      );

      if (view === "prefix") {
        h.client.setQueryData(
          [
            "slices",
            "graph",
            WORLD,
            { kind: "repo-map", repo: REPO, prefix: "src", hideTest: false },
          ],
          h.graphFixture,
        );

        h.client.setQueryData(
          [
            "slices",
            "file-table",
            WORLD,
            0,
            50,
            "path",
            "asc",
            false,
            REPO,
            "src",
          ],
          { items: [], total: 0, page: 0, pageSize: 50 },
        );
      }

      const fetchMock = mock.method(
        globalThis,
        "fetch",
        () => response,
      );

      try {
        const { useRepoPage } =
          await import("@/pages/repo/hooks/use-repo-page");

        const { RepoDrawers } =
          await import("@/pages/repo/components/repo-drawers");

        const page = await mountHook(
          h,
          "/w/:world/r/:repo",
          `/w/${WORLD}/r/${REPO}?${view === "prefix" ? "prefix=src" : `view=${view}`}&node=${encodeURIComponent(nodeId(REPO, id))}`,
          useRepoPage,
          (value) =>
            value.status === "ready"
              ? h.React.createElement(RepoDrawers, {
                  file: value.body.fileDrawer,
                  symbol: value.body.symbolDrawer,
                  directory: value.body.directoryDrawer,
                  feedback: value.body.drawerFeedback,
                })
              : null,
        );

        const dialog = h.window.document.querySelector('[role="dialog"]');
        assert.ok(dialog, "the drawer must open while /node is pending");
        assert.ok(dialog.querySelector('[aria-busy="true"]'));

        await h.React.act(async () =>
          finish(
            Response.json({
              ...h.nodeFixture,
              ...(symbolSelected ? { decl } : { file }),
            }),
          ),
        );

        await h.waitFor(
          () => dialog.querySelector('[aria-busy="true"]') === null,
        );

        assert.equal(
          h.window.document.querySelector('[role="dialog"]'),
          dialog,
        );

        assert.match(dialog.textContent ?? "", symbolSelected ? /foo/ : /a.js/);
        assert.equal(page.search().get("node"), nodeId(REPO, id));
      }

      finally {
        finish(Response.json(h.nodeFixture));
        fetchMock.mock.restore();
        await h.close();
      }
    });
  }

  for (const kind of ["world", "file", "symbol"]) {
    it(`closes the pending ${kind} drawer without reopening after its response`, async () => {
      const h = await setup();

      let finish: (response: Response) => void = () => {};

      const response = new Promise<Response>((resolve) => {
        finish = resolve;
      });

      const fetchMock = mock.method(
        globalThis,
        "fetch",
        () => response,
      );

      try {
        const { useWorldPage } =
          await import("@/pages/world/hooks/use-world-page");

        const { useFilePage } =
          await import("@/pages/file/hooks/use-file-page");

        const { useSymbolPage } =
          await import("@/pages/symbol/hooks/use-symbol-page");

        const { FileDetailsDrawer } =
          await import("@/shared/components/file-details-drawer");

        const { SymbolDrawer } =
          await import("@/pages/symbol/components/symbol-drawer");

        const id = kind === "symbol" ? "other" : target.id;

        const key = [
          "slices",
          kind === "symbol" ? "node" : "file",
          WORLD,
          REPO,
          id,
        ];

        const usePage =
          kind === "world"
            ? useWorldPage
            : kind === "file"
              ? useFilePage
              : useSymbolPage;

        const path =
          kind === "world"
            ? "/w/:world"
            : kind === "file"
              ? "/w/:world/r/:repo/f/*"
              : "/w/:world/r/:repo/s";

        const entry =
          kind === "world"
            ? `/w/${WORLD}?level=files`
            : kind === "file"
              ? `/w/${WORLD}/r/${REPO}/f/a.js?line=3`
              : `/w/${WORLD}/r/${REPO}/s?file=a.js&symbol=foo`;

        const page = await mountHook(
          h,
          path,
          `${entry}&node=${encodeURIComponent(nodeId(REPO, id))}`,
          () => usePage(),
          (value) => {
            if (value.status !== "ready") return null;

            const body = value.body;

            if ("counts" in body) {
              return h.React.createElement(SymbolDrawer, {
                drawer: body.drawer,
                feedback: body.drawerFeedback,
              });
            }

            return h.React.createElement(FileDetailsDrawer, {
              model: "fileDrawer" in body ? body.fileDrawer : body.drawer,
              feedback: body.drawerFeedback,
            });
          },
        );

        const dialog = h.window.document.querySelector('[role="dialog"]');
        assert.ok(dialog);
        assert.ok(dialog.querySelector('[aria-busy="true"]'));

        const close = [...dialog.querySelectorAll("button")].find(
          (button) => button.textContent === "назад",
        );

        assert.ok(close);
        await h.React.act(async () => close.click());
        assert.equal(page.search().has("node"), false);

        await h.React.act(async () =>
          finish(
            Response.json(
              kind === "symbol"
                ? { ...h.nodeFixture, decl: { ...decl, symbol: id } }
                : target,
            ),
          ),
        );

        await h.waitFor(() => h.client.getQueryData(key) !== undefined);

        await h.waitFor(
          () => h.window.document.querySelector('[role="dialog"]') === null,
        );

        assert.equal(page.search().has("node"), false);
      }

      finally {
        finish(Response.json(h.nodeFixture));
        fetchMock.mock.restore();
        await h.close();
      }
    });
  }

  it("retries a failed node request inside the open drawer", async () => {
    const h = await setup();

    let finish: (response: Response) => void = () => {};

    const response = new Promise<Response>((resolve) => {
      finish = resolve;
    });

    h.client.removeQueries({
      queryKey: ["slices", "node", WORLD, REPO, decl.symbol],
      exact: true,
    });

    let requests = 0;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      () => {
        requests += 1;

        return requests === 1
          ? Promise.resolve(
              Response.json({ message: "не найдено" }, { status: 404 }),
            )
          : response;
      },
    );

    try {
      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const { RepoDrawers } =
        await import("@/pages/repo/components/repo-drawers");

      await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?node=${encodeURIComponent(nodeId(REPO, decl.symbol))}`,
        useRepoPage,
        (value) =>
          value.status === "ready"
            ? h.React.createElement(RepoDrawers, {
                file: value.body.fileDrawer,
                symbol: value.body.symbolDrawer,
                directory: value.body.directoryDrawer,
                feedback: value.body.drawerFeedback,
              })
            : null,
      );

      await h.waitFor(() =>
        h.window.document.body.textContent.includes("не найдено"),
      );

      await h.waitFor(
        () => !h.window.document.querySelector("[data-starting-style]"),
      );

      const dialog = h.window.document.querySelector('[role="dialog"]');
      assert.ok(dialog);

      const retry = [...dialog.querySelectorAll("button")].find(
        (button) => button.textContent === "повторить",
      );

      assert.ok(retry, "the error drawer must offer a retry button");
      await h.React.act(async () => retry.click());

      await h.waitFor(
        () => dialog.querySelector('[aria-busy="true"]') !== null,
      );

      await h.React.act(async () => {
        finish(Response.json({ ...h.nodeFixture, decl }));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      await h.waitFor(
        () => dialog.textContent?.includes("подробнее о символе") === true,
      );

      assert.equal(h.window.document.querySelector('[role="dialog"]'), dialog);
      assert.equal(requests, 2);
    }

    finally {
      finish(Response.json(h.nodeFixture));
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("keeps a missing indexed node visible as an empty drawer", async () => {
    const h = await setup();

    h.client.setQueryData(
      ["slices", "node", WORLD, REPO, "missing"],
      h.nodeFixture,
    );

    try {
      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const { RepoDrawers } =
        await import("@/pages/repo/components/repo-drawers");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?node=${encodeURIComponent(nodeId(REPO, "missing"))}`,
        useRepoPage,
        (value) =>
          value.status === "ready"
            ? h.React.createElement(RepoDrawers, {
                file: value.body.fileDrawer,
                symbol: value.body.symbolDrawer,
                directory: value.body.directoryDrawer,
                feedback: value.body.drawerFeedback,
              })
            : null,
      );

      const dialog = h.window.document.querySelector('[role="dialog"]');
      assert.ok(dialog);
      assert.match(dialog.textContent ?? "", /узел не найден/);
      assert.equal(page.search().get("node"), nodeId(REPO, "missing"));
    }

    finally {
      await h.close();
    }
  });

  it("does not request the full file slice on the declaration list", async () => {
    const h = await setup();
    const requests: string[] = [];

    h.client.removeQueries({ queryKey: ["slices", "files", WORLD] });

    h.client.setQueryData(["slices", "decls", WORLD, firstDeclRequest], {
      items: [decl],
      total: 1,
      page: 0,
      pageSize: 50,
    });

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        requests.push(String(input));

        return new Response(JSON.stringify([]));
      },
    );

    try {
      const { useWorldPage } =
        await import("@/pages/world/hooks/use-world-page");

      const page = await mountHook(
        h,
        "/w/:world",
        `/w/${WORLD}?level=links`,
        useWorldPage,
      );

      assert.equal(page.read().status, "ready");
      assert.deepEqual(requests, []);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("applies both declaration filters from the world controls", async () => {
    const h = await setup();
    const requests: Array<Array<string | null>> = [];
    const testDecl = { ...decl, name: "testFoo", file: "a.test.js" };

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        const params = url.searchParams;
        const page = params.get("page");
        const test = params.get("test");
        const name = params.get("name");
        requests.push([page, test, name]);
        const items = name ? [] : test ? [decl] : [decl, testDecl];

        return Response.json({
          items,
          total: name ? 0 : 101,
          page: Number(page),
          pageSize: 50,
        });
      },
    );

    try {
      const { useWorldPage } =
        await import("@/pages/world/hooks/use-world-page");

      const { WorldLayout } =
        await import("@/pages/world/components/world-layout");

      const page = await mountHook(
        h,
        "/w/:world",
        `/w/${WORLD}?level=links&declPage=2`,
        useWorldPage,
        (model) =>
          model.status === "ready"
            ? h.React.createElement(WorldLayout, { body: model.body })
            : null,
      );

      function table() {
        const model = page.read();
        assert.equal(model.status, "ready");

        return model.body.declPage;
      }

      await h.waitFor(() => table().status === "ready");
      assert.deepEqual(table().rows, [decl, testDecl]);
      const checkbox = h.container.querySelector('[role="checkbox"]');
      assert.ok(checkbox instanceof h.window.HTMLElement);
      await h.React.act(async () => checkbox.click());
      await h.waitFor(() => table().status === "ready" && table().page === 0);
      assert.deepEqual(table().rows, [decl]);
      assert.equal(page.search().get("test"), "0");

      await h.React.act(async () => table().onPage(2));
      await h.waitFor(() => table().status === "ready" && table().page === 2);

      const input = h.container.querySelector(
        'input[aria-label="Поиск по имени вершины"]',
      );

      const setValue = Object.getOwnPropertyDescriptor(
        h.window.HTMLInputElement.prototype,
        "value",
      )?.set;

      assert.ok(input instanceof h.window.HTMLInputElement && setValue);

      await h.React.act(async () => {
        setValue.call(input, "missing");

        input.dispatchEvent(
          new h.window.InputEvent("input", { bubbles: true }),
        );
      });

      await h.waitFor(() => table().status === "empty");
      assert.equal(page.search().get("declName"), "missing");
      assert.equal(page.search().has("declPage"), false);
      assert.match(h.container.textContent ?? "", /вершины не найдены/);

      const clear = h.container.querySelector('[aria-label="очистить"]');

      assert.ok(clear instanceof h.window.HTMLButtonElement);
      await h.React.act(async () => clear.click());
      await h.waitFor(() => table().status === "ready");
      assert.equal(input.value, "");
      assert.equal(page.search().has("declName"), false);
      assert.equal(page.search().get("test"), "0");

      assert.deepEqual(requests, [
        ["2", null, null],
        ["0", "0", null],
        ["2", "0", null],
        ["0", "0", "missing"],
      ]);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("requests the last declaration page and replaces an obsolete URL", async () => {
    const h = await setup();
    const requested: number[] = [];

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        const current = Number(url.searchParams.get("page"));
        requested.push(current);

        return new Response(
          JSON.stringify({
            items: current === 2 ? [decl] : [],
            total: 101,
            page: current,
            pageSize: 50,
          }),
        );
      },
    );

    try {
      const { useDeclPage } = await import("@/pages/world/hooks/use-decl-page");
      let navigate: ReturnType<typeof h.router.useNavigate> | undefined;
      let navigation: ReturnType<typeof h.router.useNavigationType> | undefined;

      const page = await mountHook(
        h,
        "/w/:world",
        `/w/${WORLD}?level=links&declPage=99&filePage=2`,
        () => {
          navigate = h.router.useNavigate();
          navigation = h.router.useNavigationType();

          return useDeclPage(WORLD, true);
        },
      );

      await h.waitFor(
        () => page.read().page === 2 && page.read().status === "ready",
      );

      assert.deepEqual(requested, [99, 2]);
      assert.equal(page.search().get("declPage"), "2");
      assert.equal(page.search().get("filePage"), "2");
      assert.equal(page.search().get("level"), "links");
      assert.equal(navigation, "REPLACE");
      assert.equal(page.read().status, "ready");
      assert.deepEqual(page.read().rows, [decl]);
      await h.React.act(async () => navigate?.(-1));
      assert.equal(page.search().get("declPage"), "2");
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("does not recover a cached page of an inactive declaration list", async () => {
    const h = await setup();

    h.client.setQueryData(
      ["slices", "decls", WORLD, { ...firstDeclRequest, page: 99 }],
      { items: [], total: 101, page: 99, pageSize: 50 },
    );

    try {
      const { useDeclPage } = await import("@/pages/world/hooks/use-decl-page");

      const page = await mountHook(
        h,
        "/w/:world",
        `/w/${WORLD}?level=files&declPage=99`,
        () => useDeclPage(WORLD, false),
      );

      assert.equal(page.search().get("declPage"), "99");
      assert.equal(page.read().status, "idle");
    }

    finally {
      await h.close();
    }
  });

  it("recovers a world file table without changing graph selection", async () => {
    const h = await setup();
    const requested: number[] = [];
    const selected = nodeId(REPO, file.id);

    const row = {
      repo: REPO,
      id: file.id,
      inCount: 1,
      outCount: 1,
      prod: 0,
      test: 0,
    };

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        const current = Number(url.searchParams.get("page"));
        requested.push(current);

        return new Response(
          JSON.stringify({
            items: current === 1 ? [row] : [],
            total: 51,
            page: current,
            pageSize: 50,
          }),
        );
      },
    );

    try {
      const { useWorldPage } =
        await import("@/pages/world/hooks/use-world-page");

      const page = await mountHook(
        h,
        "/w/:world",
        `/w/${WORLD}?level=files&filePage=99&repoPage=3&node=${encodeURIComponent(selected)}`,
        useWorldPage,
      );

      await h.waitFor(() => {
        const value = page.read();

        return (
          value.status === "ready" && value.body.fileTable?.status === "ready"
        );
      });

      const value = page.read();
      assert.equal(value.status, "ready");

      if (value.status !== "ready" || value.body.fileTable?.status !== "ready")
        return;

      assert.deepEqual(requested, [99, 1]);
      assert.equal(page.search().get("filePage"), "1");
      assert.equal(page.search().get("repoPage"), "3");
      assert.equal(page.search().get("node"), selected);
      assert.deepEqual(value.body.fileTable.rows, [row]);
      assert.equal(value.body.canvas.status, "graph");
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("resets both file pages when hiding tests with an open directory", async () => {
    const h = await setup();
    const directory = nodeId(REPO, "dir/");

    for (const current of [2, 3]) {
      h.client.setQueryData(
        [
          "slices",
          "file-table",
          WORLD,
          current,
          50,
          "path",
          "asc",
          false,
          REPO,
          "",
        ],
        { items: [], total: 151, page: current, pageSize: 50 },
      );
    }

    h.client.setQueryData(
      ["slices", "file-table", WORLD, 0, 50, "path", "asc", true, REPO, ""],
      { items: [], total: 0, page: 0, pageSize: 50 },
    );

    try {
      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?filePage=3&directoryPage=2&node=${encodeURIComponent(directory)}`,
        useRepoPage,
      );

      const value = page.read();
      assert.equal(value.status, "ready");

      if (value.status !== "ready") return;

      await h.React.act(async () => value.body.onHideTest(true));
      assert.equal(page.search().has("filePage"), false);
      assert.equal(page.search().has("directoryPage"), false);
      assert.equal(page.search().get("test"), "0");
      assert.equal(page.search().get("node"), directory);
    }

    finally {
      await h.close();
    }
  });

  it("keeps file graph, source, import links and drawer navigation together", async () => {
    const h = await setup();

    try {
      const { useFilePage } = await import("@/pages/file/hooks/use-file-page");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo/f/*",
        `/w/${WORLD}/r/${REPO}/f/a.js?line=3`,
        useFilePage,
      );

      const ready = page.read();
      assert.equal(ready.status, "ready");

      if (ready.status !== "ready") return;

      assert.equal(ready.body.source.text, source.text);
      assert.equal(ready.body.graph.nodes.length, 3);

      const targetEdge = ready.body.targets.list.local[0];
      assert.ok(targetEdge);
      const { world, direction, edge } = targetEdge.namesSource;

      assert.equal(
        edgeNameModels(
          world,
          direction,
          edge,
          edge.names,
        )[0]?.nameHref,
        `/w/${WORLD}/r/${REPO}/f/b.js?line=5`,
      );

      await h.React.act(async () => ready.body.onSelect(nodeId(REPO, "a.js")));
      const opened = page.read();
      assert.equal(opened.status, "ready");

      if (opened.status !== "ready") return;

      assert.equal(opened.body.drawer?.title, "a.js");
      await h.React.act(async () => opened.body.drawer?.onClose());
      assert.equal(page.search().has("node"), false);
      assert.equal(page.search().get("line"), "3");
    }

    finally {
      await h.close();
    }
  });

  it("does not rehighlight the source range when a file drawer opens or closes", async (context) => {
    const h = await setup();
    const durations: number[] = [];

    const longSource = Array.from(
      { length: 200 },
      (_, index) =>
        `export function value${index}(input) { return input + ${index}; }`,
    ).join("\n");

    h.client.setQueryData(
      ["slices", "source", WORLD, REPO, file.id, "", null, 1, 200],
      { ...source, text: longSource },
    );

    h.client.setQueryData(
      ["slices", "file-names", WORLD, REPO, file.id, 0, 50],
      { items: [], total: 0, page: 0, pageSize: 50 },
    );

    try {
      const { useFilePage } = await import("@/pages/file/hooks/use-file-page");
      const { CodeBlock } = await import("@/shared/components/code-block");

      const { FileDetailsDrawer } =
        await import("@/shared/components/file-details-drawer");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo/f/*",
        `/w/${WORLD}/r/${REPO}/f/a.js`,
        useFilePage,
        (value) =>
          value.status === "ready"
            ? h.React.createElement(
                h.React.Fragment,
                null,
                h.React.createElement(h.React.Profiler, {
                  id: "file-source",
                  onRender: (_id, _phase, duration) => durations.push(duration),
                  children: h.React.createElement(CodeBlock, {
                    code: value.body.source.text,
                    path: value.body.file.id,
                    activeLine: value.body.line,
                    marks: value.body.marks,
                    onLine: value.body.onLine,
                  }),
                }),
                h.React.createElement(FileDetailsDrawer, {
                  model: value.body.drawer,
                }),
              )
            : null,
      );

      const initial = Math.max(...durations);
      durations.length = 0;
      const first = page.read();
      assert.equal(first.status, "ready");

      if (first.status !== "ready") return;

      const graph = first.body.graph;

      for (let index = 0; index < 3; index += 1) {
        const current = page.read();
        assert.equal(current.status, "ready");

        if (current.status !== "ready") return;

        await h.React.act(async () =>
          current.body.onSelect(nodeId(REPO, file.id)),
        );

        const open = page.read();
        assert.equal(open.status, "ready");

        if (open.status !== "ready") return;

        assert.equal(open.body.graph, graph);
        const drawer = h.window.document.querySelector("[role='dialog']");
        assert.ok(drawer);

        const close = [...drawer.querySelectorAll("button")].find(
          (item) => item.textContent === "назад",
        );

        assert.ok(close);
        await h.React.act(async () => close.click());
        assert.equal(page.search().has("node"), false);
      }

      const update = Math.max(0, ...durations);

      context.diagnostic(
        `200 lines: initial source render ${initial.toFixed(2)}ms; drawer updates ${update.toFixed(2)}ms`,
      );

      assert.ok(
        update < initial / 10,
        `source was rehighlighted: initial ${initial.toFixed(2)}ms; update ${update.toFixed(2)}ms`,
      );

      const current = page.read();
      assert.equal(current.status, "ready");

      if (current.status !== "ready") return;

      await h.React.act(async () =>
        current.body.onSelect(nodeId(REPO, file.id)),
      );

      const line = h.container.querySelector("#line-a-js-3");
      assert.ok(line);

      await h.React.act(async () =>
        line.dispatchEvent(new h.window.MouseEvent("click", { bubbles: true })),
      );

      assert.equal(page.search().get("node"), nodeId(REPO, file.id));
      assert.equal(page.search().get("line"), "3");
    }

    finally {
      await h.close();
    }
  });

  for (const [requested, expected] of [
    ["12", 12],
    ["0", 1],
    ["bad", 1],
  ] as const) {
    it(`opens the symbol source at line ${expected} for URL line=${requested}`, async () => {
      const h = await setup();

      h.client.setQueryData(
        ["slices", "source", WORLD, REPO, file.id, "", expected, null, null],
        {
          ...source,
          text: "before\nfoo()\nafter",
          startLine: expected > 1 ? expected - 1 : 1,
        },
      );

      try {
        const { useSymbolPage } =
          await import("@/pages/symbol/hooks/use-symbol-page");

        const { SymbolSource } =
          await import("@/pages/symbol/components/symbol-source");

        const page = await mountHook(
          h,
          "/w/:world/r/:repo/s",
          `/w/${WORLD}/r/${REPO}/s?file=a.js&symbol=foo&line=${requested}`,
          useSymbolPage,
          (value) =>
            value.status === "ready"
              ? h.React.createElement(SymbolSource, { body: value.body })
              : null,
        );

        const current = page.read();
        assert.equal(current.status, "ready");

        if (current.status !== "ready") return;

        assert.equal(current.body.source.line, expected);
        assert.equal(current.body.decl.line, 1);

        assert.ok(
          h.container
            .querySelector(`#line-a-js-${expected}`)
            ?.classList.contains("border-blue-600"),
        );
      }

      finally {
        await h.close();
      }
    });
  }

  it("keeps symbol metrics, source and selected node details", async () => {
    const h = await setup();

    const dependency = {
      ...declWithSignature,
      repo: "library",
      file: "dep.js",
      line: 12,
      lineStart: 12,
      lineEnd: 12,
    };

    const dependencySource = {
      absPath: "/library/dep.js",
      text: "function foo() { return 7; }",
      startLine: dependency.line,
    };

    h.client.setQueryData(
      ["slices", "node", WORLD, dependency.repo, dependency.symbol],
      { ...h.nodeFixture, decl: dependency, fanIn: 2, fanOut: 3, dead: true },
    );

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (_input: string | URL | Request) => Response.json(dependencySource),
    );

    try {
      const { useSymbolPage } =
        await import("@/pages/symbol/hooks/use-symbol-page");

      const { SymbolDrawer } =
        await import("@/pages/symbol/components/symbol-drawer");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo/s",
        `/w/${WORLD}/r/${REPO}/s?file=a.js&symbol=foo`,
        useSymbolPage,
        (value) =>
          value.status === "ready"
            ? h.React.createElement(SymbolDrawer, {
                drawer: value.body.drawer,
                feedback: value.body.drawerFeedback,
              })
            : null,
      );

      const ready = page.read();
      assert.equal(ready.status, "ready");

      if (ready.status !== "ready") return;

      assert.equal(ready.body.decl.name, "foo");
      assert.equal(ready.body.counts.fanIn, 0);
      assert.equal(ready.body.source.lines[0]?.text, source.text);

      await h.React.act(async () => {
        ready.body.onSelect(nodeId(dependency.repo, dependency.symbol));
      });

      const opened = page.read();
      assert.equal(opened.status, "ready");

      if (opened.status !== "ready") return;

      assert.equal(opened.body.drawer?.decl.repo, dependency.repo);

      const dialog = h.window.document.querySelector("[role='dialog']");
      assert.ok(dialog);

      const fields = new Map(
        Array.from(dialog.querySelectorAll("dt"), (label) => [
          label.textContent,
          label.nextElementSibling?.textContent,
        ]),
      );

      assert.equal(fields.get("репозиторий"), dependency.repo);
      assert.equal(fields.get("файл"), dependency.file);
      assert.equal(fields.get("строка"), String(dependency.line));
      assert.equal(fields.get("тип"), "function");
      assert.equal(fields.get("Кто вызывает"), "2");
      assert.equal(fields.get("Кого вызывает"), "3");
      assert.match(dialog.textContent, /\bdead\b/);
      assert.equal(dialog.querySelectorAll("figure code").length, 1);

      assert.equal(
        dialog.querySelector("a")?.getAttribute("href"),
        `/w/${WORLD}/r/library/s?file=dep.js&symbol=foo&line=12`,
      );

      assert.equal(
        dialog.querySelector("figure code")?.textContent,
        declWithSignature.signature,
      );

      assert.equal(
        dialog.querySelector("figure code .token[style*='color']")?.textContent,
        "function",
      );

      await h.waitFor(
        () =>
          dialog
            .querySelector(".code-line")
            ?.textContent?.includes(dependencySource.text) === true,
      );

      assert.equal(fetchMock.mock.callCount(), 1);

      const request = new URL(
        String(fetchMock.mock.calls[0]?.arguments[0]),
        "http://localhost",
      );

      assert.ok(request.pathname.endsWith("/source"));
      assert.equal(request.searchParams.get("repo"), dependency.repo);
      assert.equal(request.searchParams.get("file"), dependency.file);
      assert.equal(request.searchParams.get("line"), String(dependency.line));

      await h.React.act(async () => opened.body.drawer?.onClose());
      assert.equal(page.search().has("node"), false);
      assert.equal(page.search().get("symbol"), "foo");
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("keeps a ready repo table across pending-to-success query transitions", async () => {
    const h = await setup();
    let complete: ((response: Response) => void) | undefined;

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      () =>
        new Promise<Response>((resolve) => {
          complete = resolve;
        }),
    );

    try {
      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}`,
        useRepoPage,
      );

      const ready = page.read();
      assert.equal(ready.status, "ready");

      if (ready.status !== "ready") return;

      assert.equal(ready.body.table.status, "ready");
      await h.React.act(async () => ready.body.onHideTest(true));
      const changed = page.read();
      assert.equal(changed.status, "ready");

      if (changed.status !== "ready") return;

      assert.equal(changed.body.table.status, "pending");

      await h.React.act(async () => {
        complete?.(
          new Response(
            JSON.stringify({ items: [], total: 0, page: 0, pageSize: 50 }),
          ),
        );
      });

      await h.waitFor(() => {
        const current = page.read();

        return (
          current.status === "ready" && current.body.table.status === "ready"
        );
      });

      const loaded = page.read();
      assert.equal(loaded.status, "ready");

      if (loaded.status !== "ready") return;

      assert.equal(loaded.body.table.status, "ready");
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("keeps world file-table navigation independent of graph selection", async () => {
    const h = await setup();

    try {
      const { useWorldPage } =
        await import("@/pages/world/hooks/use-world-page");

      const page = await mountHook(
        h,
        "/w/:world",
        `/w/${WORLD}?level=files&node=${encodeURIComponent(nodeId(REPO, "a.js"))}`,
        useWorldPage,
      );

      const ready = page.read();
      assert.equal(ready.status, "ready");

      if (ready.status !== "ready") return;

      assert.equal(ready.body.canvas.status, "graph");
      assert.equal(ready.body.fileDrawer?.title, "a.js");

      await h.React.act(async () =>
        ready.body.fileTable?.onSort({ id: "in", dir: "desc" }),
      );

      assert.equal(page.search().get("fileSort"), "in");
      assert.equal(page.search().get("fileDir"), "desc");
      assert.equal(page.search().get("node"), nodeId(REPO, "a.js"));
      assert.equal(page.search().has("filePage"), false);
    }

    finally {
      await h.close();
    }
  });

  it("preserves the empty fixture without enabling dependent queries", async () => {
    const h = await setup();

    try {
      const { useFilePage } = await import("@/pages/file/hooks/use-file-page");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo/f/*",
        "/w/blank/r/app/f/a.js",
        useFilePage,
      );

      assert.equal(page.read().status, "empty");

      const dependent = h.client
        .getQueryCache()
        .findAll()
        .filter((query) => query.queryKey[2] === "");

      assert.equal(
        dependent.every((query) => query.state.fetchStatus === "idle"),
        true,
      );
    }

    finally {
      await h.close();
    }
  });

  it("keeps a valid declaration page and resets only its own page on sort", async () => {
    const h = await setup();

    try {
      const { useDeclPage } = await import("@/pages/world/hooks/use-decl-page");

      h.client.setQueryData(
        ["slices", "decls", WORLD, { ...firstDeclRequest, page: 2 }],
        { items: [decl], total: 101, page: 2, pageSize: 50 },
      );

      const page = await mountHook(
        h,
        "/w/:world",
        `/w/${WORLD}?level=links&declPage=2&filePage=2`,
        () => useDeclPage(WORLD, true),
      );

      const ready = page.read();
      assert.equal(ready.status, "ready");
      assert.equal(ready.page, 2);
      assert.equal(ready.pagerPage, 2);
      await h.React.act(async () => ready.onSort({ id: "name", dir: "desc" }));
      assert.equal(page.search().has("declPage"), false);
      assert.equal(page.search().get("declSort"), "name");
      assert.equal(page.search().get("filePage"), "2");
      assert.equal(page.search().get("level"), "links");
    }

    finally {
      await h.close();
    }
  });

  it("opens an export door and requests source using the resolved declaration", async () => {
    const h = await setup();
    const requests: URL[] = [];
    h.client.removeQueries({ queryKey: ["slices", "source", WORLD] });

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(url);

        if (url.pathname.endsWith("/node")) {
          assert.equal(url.searchParams.get("id"), "door/a.js/alias");

          return Response.json({ ...h.nodeFixture, decl: declWithSignature });
        }

        assert.ok(url.pathname.endsWith("/source"));
        assert.equal(url.searchParams.get("file"), "a.js");

        return Response.json(source);
      },
    );

    try {
      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const { RepoDrawers } =
        await import("@/pages/repo/components/repo-drawers");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?node=${encodeURIComponent(nodeId(REPO, "door/a.js/alias"))}`,
        useRepoPage,
        (value) =>
          value.status === "ready"
            ? h.React.createElement(RepoDrawers, {
                file: value.body.fileDrawer,
                symbol: value.body.symbolDrawer,
                directory: value.body.directoryDrawer,
                feedback: value.body.drawerFeedback,
              })
            : null,
      );

      await h.waitFor(() => {
        const current = page.read();

        return (
          current.status === "ready" &&
          current.body.symbolDrawer?.source?.text === source.text
        );
      });

      const current = page.read();
      assert.equal(current.status, "ready");

      if (current.status !== "ready") return;

      assert.equal(current.body.symbolDrawer?.title, "foo");
      assert.equal(current.body.fileDrawer, null);

      const dialog = h.window.document.querySelector("[role='dialog']");
      const signature = dialog?.querySelector("figure code");

      const type = [...(dialog?.querySelectorAll("dt") ?? [])].find(
        (label) => label.textContent === "тип",
      );

      assert.equal(type?.nextElementSibling?.textContent, "function");
      assert.equal(dialog?.querySelectorAll("figure code").length, 1);
      assert.equal(signature?.textContent, declWithSignature.signature);

      assert.equal(
        signature?.querySelector(".token[style*='color']")?.textContent,
        "function",
      );

      assert.deepEqual(
        requests.map((url) => url.pathname.split("/").at(-1)),
        ["node", "source"],
      );
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("opens a repo symbol without requesting it as a file", async () => {
    const h = await setup();

    const symbol =
      "src/pages/admin/news/create/page.tsx///CreateNewsPage/function";

    const selected = { ...decl, name: "CreateNewsPage", symbol, line: 7 };
    const fileRequests: string[] = [];

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        fileRequests.push(String(input));

        return new Response(JSON.stringify({ message: "не найдено" }), {
          status: 404,
        });
      },
    );

    try {
      h.client.setQueryData(["slices", "node", WORLD, REPO, symbol], {
        ...h.nodeFixture,
        decl: selected,
      });

      h.client.setQueryData(
        ["slices", "source", WORLD, REPO, file.id, "", 7, null, null],
        source,
      );

      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?node=${encodeURIComponent(nodeId(REPO, symbol))}`,
        useRepoPage,
      );

      const ready = page.read();
      assert.equal(ready.status, "ready");

      if (ready.status !== "ready") return;

      assert.deepEqual(fileRequests, []);
      assert.equal(ready.body.drawerFeedback, null);
      assert.equal(ready.body.fileDrawer, null);
      assert.equal(ready.body.symbolDrawer?.title, "CreateNewsPage");
      assert.equal(ready.body.symbolDrawer?.source?.text, source.text);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("keeps the repo symbol drawer open when an old failed file query refetches", async () => {
    const h = await setup();
    const key = ["slices", "file", WORLD, REPO, decl.symbol];
    let finishFileRequest: ((response: Response) => void) | undefined;

    const response = new Promise<Response>((resolve) => {
      finishFileRequest = resolve;
    });

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      () => response,
    );

    try {
      h.client.setQueryDefaults(key, {
        refetchOnMount: false,
        retryOnMount: false,
      });

      h.client
        .getQueryCache()
        .build(h.client, { queryKey: key })
        .setState({
          status: "error",
          error: new Error("не найдено"),
          errorUpdatedAt: Date.now(),
        });

      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?node=${encodeURIComponent(nodeId(REPO, decl.symbol))}`,
        useRepoPage,
      );

      const opened = page.read();
      assert.equal(opened.status, "ready");

      if (opened.status !== "ready") return;

      assert.equal(opened.body.symbolDrawer?.title, decl.name);

      await h.React.act(async () => {
        void h.client.refetchQueries({ queryKey: key, exact: true });
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      const refetching = page.read();
      assert.equal(refetching.status, "ready");

      if (refetching.status !== "ready") return;

      assert.equal(refetching.body.symbolDrawer?.title, decl.name);
      assert.equal(fetchMock.mock.callCount(), 0);
    }

    finally {
      finishFileRequest?.(
        new Response(JSON.stringify({ message: "не найдено" }), {
          status: 404,
        }),
      );

      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("waits for declaration data before classifying a deep-linked repo node", async () => {
    const h = await setup();
    const chainKey = ["slices", "node", WORLD, REPO, decl.symbol];
    const requests: string[] = [];
    let finishChainRequest: ((response: Response) => void) | undefined;

    const response = new Promise<Response>((resolve) => {
      finishChainRequest = resolve;
    });

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      (input: string | URL | Request) => {
        requests.push(String(input));

        return response;
      },
    );

    try {
      h.client.removeQueries({ queryKey: chainKey, exact: true });
      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?node=${encodeURIComponent(nodeId(REPO, decl.symbol))}`,
        useRepoPage,
      );

      assert.deepEqual(requests, [
        `/api/w/${WORLD}/node?repo=${REPO}&id=${decl.symbol}`,
      ]);

      await h.React.act(async () => {
        finishChainRequest?.(
          new Response(JSON.stringify({ ...h.nodeFixture, decl }), {
            status: 200,
          }),
        );

        await h.client.fetchQuery({ queryKey: chainKey });
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      const ready = page.read();
      assert.equal(ready.status, "ready");

      if (ready.status !== "ready") return;

      assert.equal(ready.body.symbolDrawer?.title, decl.name);
      assert.equal(ready.body.fileDrawer, null);

      assert.deepEqual(requests, [
        `/api/w/${WORLD}/node?repo=${REPO}&id=${decl.symbol}`,
      ]);
    }

    finally {
      finishChainRequest?.(
        new Response(JSON.stringify({ ...h.nodeFixture, decl }), {
          status: 200,
        }),
      );

      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("keeps actual files distinct from symbols and closes their drawer via URL state", async () => {
    const h = await setup();

    try {
      h.client.setQueryData(
        ["slices", "chain", WORLD, REPO],
        [decl, { ...decl, symbol: file.id }],
      );

      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?node=${encodeURIComponent(nodeId(REPO, file.id))}`,
        useRepoPage,
      );

      const ready = page.read();
      assert.equal(ready.status, "ready");

      if (ready.status !== "ready") return;

      assert.equal(ready.body.fileDrawer?.title, file.id);
      assert.equal(ready.body.symbolDrawer, null);
      await h.React.act(async () => ready.body.fileDrawer?.onClose());
      const closed = page.read();
      assert.equal(closed.status, "ready");

      if (closed.status !== "ready") return;

      assert.equal(closed.body.fileDrawer, null);
      assert.equal(closed.body.symbolDrawer, null);
      assert.equal(page.search().has("node"), false);
    }

    finally {
      await h.close();
    }
  });

  it("opens a directory node without requesting a synthetic file or source", async () => {
    const h = await setup();
    const prefix = "src/features/partners/features/formats";
    const requests: string[] = [];

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        requests.push(String(input));

        return new Response(JSON.stringify({ message: "не найдено" }), {
          status: 404,
        });
      },
    );

    try {
      h.client.setQueryData(["slices", "heat", WORLD, REPO, prefix], []);

      h.client.setQueryData(
        [
          "slices",
          "file-table",
          WORLD,
          0,
          50,
          "path",
          "asc",
          false,
          REPO,
          prefix,
        ],
        { items: [], total: 0, page: 0, pageSize: 50 },
      );

      h.client.setQueryData(
        [
          "slices",
          "graph",
          WORLD,
          { kind: "repo-map", repo: REPO, prefix, hideTest: false },
        ],
        h.graphFixture,
      );

      h.client.setQueryData(
        ["slices", "node", WORLD, REPO, `dir/${prefix}`, prefix],
        { ...h.nodeFixture, directory: { repo: REPO, path: prefix } },
      );

      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?prefix=${encodeURIComponent(prefix)}&node=${encodeURIComponent(nodeId(REPO, `dir/${prefix}`))}`,
        useRepoPage,
      );

      const ready = page.read();
      assert.equal(ready.status, "ready");

      if (ready.status !== "ready") return;

      assert.deepEqual(requests, []);
      assert.equal(ready.body.drawerFeedback, null);
      assert.equal(ready.body.fileDrawer, null);
      assert.equal(ready.body.symbolDrawer, null);
      assert.equal(ready.body.directoryDrawer?.path, prefix);
      assert.equal(ready.body.directoryDrawer?.repo, REPO);
      assert.equal(ready.body.directoryDrawer?.table.status, "ready");
      await h.React.act(async () => ready.body.directoryDrawer?.onClose());
      const closed = page.read();
      assert.equal(closed.status, "ready");

      if (closed.status !== "ready") return;

      assert.equal(closed.body.directoryDrawer, null);
      assert.equal(page.search().get("prefix"), prefix);
      assert.deepEqual(requests, []);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("renders the root directory drawer and opens a file from its table", async () => {
    const h = await setup();

    try {
      h.client.setQueryData(
        ["slices", "file-table", WORLD, 0, 50, "path", "asc", false, REPO, ""],
        {
          items: [
            {
              repo: REPO,
              id: file.id,
              inCount: 1,
              outCount: 1,
              prod: 0,
              test: 0,
            },
          ],
          total: 1,
          page: 0,
          pageSize: 50,
        },
      );

      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const { RepoDrawers } =
        await import("@/pages/repo/components/repo-drawers");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?node=${encodeURIComponent(nodeId(REPO, "dir/"))}`,
        useRepoPage,
        (value) =>
          value.status === "ready"
            ? h.React.createElement(RepoDrawers, {
                file: value.body.fileDrawer,
                symbol: value.body.symbolDrawer,
                directory: value.body.directoryDrawer,
              })
            : null,
      );

      const ready = page.read();
      assert.equal(ready.status, "ready");

      if (ready.status !== "ready") return;

      assert.equal(ready.body.directoryDrawer?.title, ".");
      assert.equal(ready.body.directoryDrawer?.path, "");
      const dialog = h.window.document.querySelector('[role="dialog"]');
      assert.ok(dialog);
      assert.ok(dialog.textContent?.includes("перейти в каталог"));
      const row = dialog.querySelector('tbody tr[tabindex="0"]');
      assert.ok(row);

      await h.React.act(async () => {
        row.dispatchEvent(new h.window.MouseEvent("click", { bubbles: true }));
      });

      const opened = page.read();
      assert.equal(opened.status, "ready");

      if (opened.status !== "ready") return;

      assert.equal(opened.body.directoryDrawer, null);
      assert.equal(opened.body.fileDrawer?.title, file.id);
      assert.equal(page.search().get("node"), nodeId(REPO, file.id));
    }

    finally {
      await h.close();
    }
  });

  it("resolves a neighboring directory in the target repo", async () => {
    const h = await setup();
    const prefix = "src/features/formats";
    const requests: string[] = [];

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        requests.push(String(input));

        return new Response(JSON.stringify({ message: "не найдено" }), {
          status: 404,
        });
      },
    );

    try {
      const local = {
        ...file,
        id: `${prefix}/a.js`,
        out: [
          {
            repo: "ui",
            to: "src/index.ts",
            kind: "import",
            specifiers: ["foo"],
          },
        ],
      };

      h.client.setQueryData(["slices", "files", WORLD], [local]);
      h.client.setQueryData(["slices", "heat", WORLD, REPO, prefix], []);

      h.client.setQueryData(
        [
          "slices",
          "file-table",
          WORLD,
          0,
          50,
          "path",
          "asc",
          false,
          REPO,
          prefix,
        ],
        { items: [], total: 0, page: 0, pageSize: 50 },
      );

      h.client.setQueryData(
        [
          "slices",
          "file-table",
          WORLD,
          0,
          50,
          "path",
          "asc",
          false,
          "ui",
          "src",
        ],
        { items: [], total: 0, page: 0, pageSize: 50 },
      );

      h.client.setQueryData(
        [
          "slices",
          "graph",
          WORLD,
          { kind: "repo-map", repo: REPO, prefix, hideTest: false },
        ],
        h.graphFixture,
      );

      h.client.setQueryData(
        ["slices", "node", WORLD, REPO, "dir/ui/src", prefix],
        { ...h.nodeFixture, directory: { repo: "ui", path: "src" } },
      );

      const { useRepoPage } = await import("@/pages/repo/hooks/use-repo-page");

      const page = await mountHook(
        h,
        "/w/:world/r/:repo",
        `/w/${WORLD}/r/${REPO}?prefix=${encodeURIComponent(prefix)}&node=${encodeURIComponent(nodeId(REPO, "dir/ui/src"))}`,
        useRepoPage,
      );

      const ready = page.read();
      assert.equal(ready.status, "ready");

      if (ready.status !== "ready") return;

      assert.deepEqual(requests, []);
      assert.equal(ready.body.directoryDrawer?.repo, "ui");
      assert.equal(ready.body.directoryDrawer?.path, "src");

      const href = new URL(
        ready.body.directoryDrawer?.href ?? "",
        "http://localhost",
      );

      assert.equal(href.pathname, `/w/${WORLD}/r/ui`);
      assert.equal(href.searchParams.get("prefix"), "src");
      assert.equal(href.searchParams.has("node"), false);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });
});
