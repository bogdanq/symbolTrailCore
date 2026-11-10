import assert from "node:assert/strict";
import { it, mock } from "node:test";
import type { FileGroup } from "@/api/search/types";
import type { NodeDetail } from "@/api/graph/types";
import { parseQuery } from "@/shared/search/query";
import { createReactHarness } from "@/shared/test/react";

const group: FileGroup = {
  world: "workspace",
  repo: "app",
  path: "index.ts",
  hits: [
    {
      world: "workspace",
      repo: "app",
      path: "index.ts",
      line: 1,
      text: "export { foo }",
    },
  ],
};

const details: NodeDetail = {
  file: null,
  directory: null,
  heat: null,
  fanIn: 2,
  fanOut: 1,
  testCalls: 0,
  callers: 2,
  dead: false,
  decl: {
    repo: "consumer",
    file: "caller.ts",
    symbol: "caller.ts///useFoo/function",
    name: "useFoo",
    line: 7,
    role: "decl",
    signature: "useFoo()",
    originRepo: null,
    originFile: null,
    originSymbol: null,
    lineStart: 7,
    lineEnd: 15,
  },
};

async function mount(h: Awaited<ReturnType<typeof createReactHarness>>) {
  const { SearchResults } = await import("./search-results");
  let location = "";
  let navigate: ReturnType<typeof h.router.useNavigate> | undefined;

  function Probe() {
    const [params] = h.router.useSearchParams();
    location = h.router.useLocation().search;
    navigate = h.router.useNavigate();

    return h.React.createElement(SearchResults, {
      groups: [group],
      terms: ["foo"],
      tokens: parseQuery(params.get("q") ?? ""),
      openLine: Number(params.get("line") ?? 1),
      active: true,
      unused: params.get("unused") === "prod",
      totalLabel: "1 результат",
    });
  }

  await h.render(
    h.React.createElement(
      h.router.MemoryRouter,
      {
        initialEntries: ["/find?q=foo&unused=prod"],
        future: { v7_startTransition: true, v7_relativeSplatPath: true },
      },
      h.React.createElement(Probe),
    ),
  );

  async function click(label: string) {
    const button = [...h.window.document.querySelectorAll("button")].find(
      (item) => item.textContent === label,
    );

    assert.ok(button, label);
    await h.React.act(async () => button.click());
  }

  async function open() {
    const link = h.container.querySelector("article header a");
    assert.ok(link);

    await h.React.act(async () =>
      link.dispatchEvent(
        new h.window.MouseEvent("click", { bubbles: true, cancelable: true }),
      ),
    );

    await h.waitFor(
      () =>
        h.container
          .querySelector('[aria-label="экспорты файла"]')
          ?.textContent?.includes("foo") === true,
    );
  }

  return {
    click,
    open,
    location: () => location,
    navigate: (url: string) => navigate?.(url),
  };
}

function response(url: URL) {
  if (url.pathname.endsWith("/source")) {
    if (url.searchParams.get("file") === "caller.ts") {
      return Response.json({
        absPath: "/root/caller.ts",
        text: "function useFoo() {\n  // до вызова\n\n\n\n  foo();\n}",
        startLine: 7,
        totalLines: 20,
      });
    }

    return Response.json({
      absPath: `/root/${url.searchParams.get("file")}`,
      text: "export function useFoo() { foo(); }",
      startLine: 1,
      totalLines: 1,
    });
  }

  if (url.pathname.endsWith("/file-exports")) {
    return Response.json({
      items: [{ name: "foo", file: "decl.ts", line: 10 }],
      total: 1,
      page: 0,
      pageSize: 50,
    });
  }

  if (url.pathname.endsWith("/export-refs")) {
    return Response.json({
      items: [{ repo: "consumer", file: "caller.ts", line: 12, role: "call" }],
      total: 1,
      page: 0,
      pageSize: 50,
    });
  }

  throw new Error(`unexpected request ${url}`);
}

it("opens exports under expanded search code and opens the caller in the existing symbol view", async () => {
  const h = await createReactHarness();
  const requests: URL[] = [];

  let finish: (value: Response) => void = () => {};

  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });

  const fetchMock = mock.method(
    globalThis,
    "fetch",
    (input: string | URL | Request) => {
      const url = new URL(String(input), "http://localhost");
      requests.push(url);

      return url.pathname.endsWith("/node")
        ? pending
        : Promise.resolve(response(url));
    },
  );

  try {
    const page = await mount(h);
    assert.equal(requests.length, 0);

    assert.equal(
      h.container.querySelector('[aria-label="экспорты файла"]'),
      null,
    );

    await page.open();

    assert.ok(
      h.container.querySelector(
        'article [role="region"][aria-label="код файла"] code',
      ),
    );

    assert.ok(
      h.container.querySelector('article footer [aria-label="экспорты файла"]'),
    );

    assert.equal(
      requests.filter((url) => url.pathname.endsWith("/export-refs")).length,
      0,
    );

    await page.click("foo");

    await h.waitFor(
      () => h.container.textContent?.includes("caller.ts:12") === true,
    );

    const location = page.location();
    await page.click("caller.ts:12");

    await h.waitFor(
      () =>
        h.window.document.querySelector(
          '[role="dialog"] [aria-busy="true"]',
        ) !== null,
    );

    assert.equal(page.location(), location);

    const node = requests.find((url) => url.pathname.endsWith("/node"));

    assert.ok(node);
    assert.equal(node.searchParams.get("repo"), "consumer");
    assert.equal(node.searchParams.get("file"), "caller.ts");
    assert.equal(node.searchParams.get("line"), "12");

    await h.React.act(async () => {
      finish(Response.json(details));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await h.waitFor(
      () =>
        h.window.document
          .querySelector('[role="dialog"]')
          ?.textContent?.includes("useFoo()") === true,
    );

    const dialog = h.window.document.querySelector('[role="dialog"]');
    assert.ok(dialog);
    assert.match(dialog.textContent ?? "", /Кто вызывает2/);
    assert.match(dialog.textContent ?? "", /Кого вызывает1/);

    const more = [...dialog.querySelectorAll("a")].find(
      (link) => link.textContent === "подробнее о символе",
    );

    assert.ok(more?.getAttribute("href")?.includes("/r/consumer/s?"));

    assert.equal(
      new URL(
        more?.getAttribute("href") ?? "",
        "http://localhost",
      ).searchParams.get("line"),
      "12",
    );

    await h.waitFor(() => dialog.querySelector("#line-caller-ts-12") !== null);

    assert.ok(
      dialog
        .querySelector("#line-caller-ts-12")
        ?.classList.contains("border-blue-600"),
    );

    assert.equal(
      dialog
        .querySelector("#line-caller-ts-7")
        ?.classList.contains("border-blue-600"),
      false,
    );

    const sourceRequest = requests.find(
      (url) =>
        url.pathname.endsWith("/source") &&
        url.searchParams.get("repo") === "consumer",
    );

    assert.equal(sourceRequest?.searchParams.get("line"), "12");
    await page.click("назад");

    await h.waitFor(
      () => h.window.document.querySelector('[role="dialog"]') === null,
    );

    assert.equal(page.location(), location);
    assert.ok(h.container.textContent?.includes("все места использования foo"));
  }

  finally {
    finish(Response.json(details));
    fetchMock.mock.restore();
    await h.close();
  }
});

it("keeps usage errors retryable and ignores a late response after the file collapses", async () => {
  const h = await createReactHarness();
  let attempts = 0;

  let finish: (value: Response) => void = () => {};

  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });

  const fetchMock = mock.method(
    globalThis,
    "fetch",
    (input: string | URL | Request) => {
      const url = new URL(String(input), "http://localhost");

      if (!url.pathname.endsWith("/node"))
        return Promise.resolve(response(url));

      attempts += 1;

      return attempts === 1
        ? Promise.resolve(
            Response.json({ message: "details failed" }, { status: 500 }),
          )
        : pending;
    },
  );

  try {
    const page = await mount(h);
    await page.open();
    await page.click("foo");

    await h.waitFor(
      () => h.container.textContent?.includes("caller.ts:12") === true,
    );

    await page.click("caller.ts:12");

    await h.waitFor(() =>
      h.window.document.body.textContent.includes("details failed"),
    );

    await page.click("повторить");

    await h.waitFor(
      () =>
        h.window.document.querySelector(
          '[role="dialog"] [aria-busy="true"]',
        ) !== null,
    );

    await page.click("назад");

    await h.React.act(async () => page.navigate("/find?q=another"));

    await h.React.act(async () => {
      finish(Response.json(details));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await h.waitFor(
      () => h.window.document.querySelector('[role="dialog"]') === null,
    );

    assert.equal(
      h.container.querySelector('[aria-label="экспорты файла"]'),
      null,
    );

    assert.equal(attempts, 2);
  }

  finally {
    finish(Response.json(details));
    fetchMock.mock.restore();
    await h.close();
  }
});

it("shows source for a top-level usage without inventing a containing symbol", async () => {
  const h = await createReactHarness();

  const fetchMock = mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request) => {
      const url = new URL(String(input), "http://localhost");

      return url.pathname.endsWith("/node")
        ? Response.json({ ...details, decl: null })
        : response(url);
    },
  );

  try {
    const page = await mount(h);
    await page.open();
    await page.click("foo");

    await h.waitFor(
      () => h.container.textContent?.includes("caller.ts:12") === true,
    );

    await page.click("caller.ts:12");

    await h.waitFor(
      () =>
        h.window.document
          .querySelector('[role="dialog"]')
          ?.textContent?.includes("символ для этого места не найден") === true,
    );

    const link = [
      ...h.window.document.querySelectorAll('[role="dialog"] a'),
    ].find((item) => item.textContent === "открыть место использования");

    assert.equal(
      link?.getAttribute("href"),
      "/w/workspace/r/consumer/f/caller.ts?line=12",
    );
  }

  finally {
    fetchMock.mock.restore();
    await h.close();
  }
});
