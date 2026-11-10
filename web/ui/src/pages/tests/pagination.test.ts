import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { WorldCatalogRow } from "@/api/worlds/types";
import { createReactHarness } from "@/shared/test/react";

const world: WorldCatalogRow = {
  name: "workspace",
  dbPath: "/workspace.sqlite",
  bytes: 100,
  at: null,
  repoCount: 0,
  fileCount: 0,
  error: null,
};

describe("pagination URL recovery", () => {
  for (const catalog of [false, true]) {
    for (const total of [0, 1]) {
      it(`recovers ${catalog ? "search catalog" : "worlds"} with total ${total}`, async () => {
        const h = await createReactHarness();
        const requests: number[] = [];
        const pageKey = catalog ? "catalogPage" : "page";

        const fetchMock = mock.method(
          globalThis,
          "fetch",
          async (input: string | URL | Request) => {
            const url = new URL(String(input), "http://localhost");

            if (url.pathname !== "/api/worlds") {
              return new Response(JSON.stringify([]));
            }

            const page = Number(url.searchParams.get("page"));
            requests.push(page);

            return new Response(
              JSON.stringify({
                items: page === 0 && total > 0 ? [world] : [],
                total,
                page,
                pageSize: 50,
              }),
            );
          },
        );

        try {
          const { useWorldsPage } =
            await import("@/pages/worlds/hooks/use-worlds-page");

          const { useCatalogBoard } =
            await import("@/pages/search/hooks/use-catalog-board");

          let search = new URLSearchParams();
          let ready = false;
          let count = -1;

          const useValue = catalog
            ? () => {
                const value = useCatalogBoard();
                ready = value.catalog.status === "success" && !value.recovering;
                count = value.catalog.data?.items.length ?? -1;
              }
            : () => {
                const value = useWorldsPage();
                ready = value.status === "ready";
                count = value.status === "ready" ? value.body.cards.length : -1;
              };

          function Probe() {
            useValue();
            search = h.router.useSearchParams()[0];

            return null;
          }

          await h.render(
            h.React.createElement(
              h.router.MemoryRouter,
              {
                initialEntries: [
                  `${catalog ? "/find" : "/"}?${pageKey}=99&repoPage=4`,
                ],
                future: {
                  v7_startTransition: true,
                  v7_relativeSplatPath: true,
                },
              },
              h.React.createElement(Probe),
            ),
          );

          await h.waitFor(() => ready && !search.has(pageKey));
          assert.deepEqual(requests, [99, 0]);
          assert.equal(count, total);
          assert.equal(search.get("repoPage"), "4");
        }

        finally {
          fetchMock.mock.restore();
          await h.close();
        }
      });
    }
  }

  it("recovers a search page while preserving scope and clearing its selected line", async () => {
    const h = await createReactHarness();
    const requests: URL[] = [];

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        requests.push(url);
        const page = Number(url.searchParams.get("page"));

        return new Response(
          JSON.stringify({
            groups:
              page === 1
                ? [
                    {
                      world: "workspace",
                      repo: "app",
                      path: "a.js",
                      hits: [
                        {
                          world: "workspace",
                          repo: "app",
                          path: "a.js",
                          line: 6,
                          text: "foo()",
                        },
                      ],
                    },
                  ]
                : [],
            total: 51,
            page,
            pageSize: 50,
            unit: "hits",
          }),
        );
      },
    );

    try {
      const { useSearchController } =
        await import("@/pages/search/hooks/use-search-controller");

      let state: ReturnType<typeof useSearchController> | undefined;
      let search = new URLSearchParams();

      const params = new URLSearchParams({
        q: "world:workspace repo:app foo",
        page: "99",
        line: "5",
        unused: "prod",
      });

      function Probe() {
        state = useSearchController();
        search = h.router.useSearchParams()[0];

        return null;
      }

      await h.render(
        h.React.createElement(
          h.router.MemoryRouter,
          {
            initialEntries: [`/find?${params}`],
            future: { v7_startTransition: true, v7_relativeSplatPath: true },
          },
          h.React.createElement(Probe),
        ),
      );

      await h.waitFor(() => state?.groups.length === 1 && !state.fetching);

      assert.deepEqual(
        requests.map((url) => Number(url.searchParams.get("page"))),
        [99, 1],
      );

      assert.equal(search.get("page"), "1");
      assert.equal(search.get("q"), params.get("q"));
      assert.equal(search.get("unused"), "prod");
      assert.equal(search.has("line"), false);
      assert.equal(state?.pageLabel, "2 / 2");
      assert.equal(state?.groups[0]?.hits[0]?.line, 6);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });

  it("waits for new search totals instead of recovering from placeholder data", async () => {
    const h = await createReactHarness();
    const requested: string[] = [];
    let complete: ((response: Response) => void) | undefined;

    function body(page: number, total: number, text: string) {
      return new Response(
        JSON.stringify({
          groups:
            text === ""
              ? []
              : [
                  {
                    world: "workspace",
                    repo: "app",
                    path: "a.js",
                    hits: [
                      {
                        world: "workspace",
                        repo: "app",
                        path: "a.js",
                        line: 1,
                        text,
                      },
                    ],
                  },
                ],
          total,
          page,
          pageSize: 50,
          unit: "hits",
        }),
      );
    }

    const fetchMock = mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        const url = new URL(String(input), "http://localhost");
        const query = url.searchParams.get("q");
        const page = Number(url.searchParams.get("page"));
        requested.push(`${query}:${page}`);

        if (query === "bar" && page === 99) {
          return new Promise<Response>((resolve) => {
            complete = resolve;
          });
        }

        return body(
          page,
          query === "foo" ? 1 : 51,
          query ?? "",
        );
      },
    );

    try {
      const { useSearchController } =
        await import("@/pages/search/hooks/use-search-controller");

      let state: ReturnType<typeof useSearchController> | undefined;
      let navigate: ReturnType<typeof h.router.useNavigate> | undefined;
      let search = new URLSearchParams();

      function Probe() {
        state = useSearchController();
        navigate = h.router.useNavigate();
        search = h.router.useSearchParams()[0];

        return null;
      }

      await h.render(
        h.React.createElement(
          h.router.MemoryRouter,
          {
            initialEntries: ["/find?q=foo"],
            future: { v7_startTransition: true, v7_relativeSplatPath: true },
          },
          h.React.createElement(Probe),
        ),
      );

      await h.waitFor(() => state?.groups[0]?.hits[0]?.text === "foo");
      await h.React.act(async () => navigate?.("/find?q=bar&page=99"));
      assert.equal(search.get("page"), "99");
      assert.equal(state?.groups[0]?.hits[0]?.text, "foo");
      assert.equal(state?.fetching, true);

      await h.React.act(async () =>
        complete?.(
          body(
            99,
            51,
            "",
          ),
        ),
      );

      await h.waitFor(
        () => state?.groups[0]?.hits[0]?.text === "bar" && !state.fetching,
      );

      assert.equal(search.get("page"), "1");
      assert.deepEqual(requested, ["foo:0", "bar:99", "bar:1"]);
    }

    finally {
      fetchMock.mock.restore();
      await h.close();
    }
  });
});
