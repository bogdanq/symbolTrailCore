import assert from "node:assert/strict";
import { Window } from "happy-dom";
import {
  after,
  afterEach,
  before,
  beforeEach,
  describe,
  it,
  mock,
} from "node:test";

const QUERY =
  "world:nodejs repo:nodejs file:src/code-index/file-graph/repo/repo-index.ts snapshotName world:react repo:cpa-front absPath";

async function createHarness() {
  const window = new Window({ url: "http://localhost/find" });
  const original = new Map<string, PropertyDescriptor | undefined>();

  for (const key of [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLButtonElement",
    "HTMLFieldSetElement",
    "Element",
    "Node",
    "Document",
    "DocumentFragment",
    "NodeFilter",
    "Event",
    "MouseEvent",
    "KeyboardEvent",
    "FocusEvent",
    "MutationObserver",
    "ResizeObserver",
    "IntersectionObserver",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ]) {
    original.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    const value: unknown = Reflect.get(window, key);

    Object.defineProperty(
      globalThis,
      key,
      {
        configurable: true,
        value:
          typeof value === "function" && /^[a-z]/.test(key)
            ? value.bind(window)
            : value,
      },
    );
  }

  Reflect.set(
    globalThis,
    "IS_REACT_ACT_ENVIRONMENT",
    true,
  );

  const [React, ReactDOM, query, router, controller, field, results] =
    await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("@tanstack/react-query"),
      import("react-router-dom"),
      import("@/pages/search/hooks/use-search-controller"),
      import("@/pages/search/components/query-field"),
      import("@/pages/search/components/search-results"),
    ]);

  const client = new query.QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const container = window.document.createElement("div");
  window.document.body.appendChild(container);
  const root = ReactDOM.createRoot(container as unknown as HTMLElement);
  let current: ReturnType<typeof controller.useSearchController> | undefined;
  let navigate: ReturnType<typeof router.useNavigate> | undefined;
  const durations: number[] = [];
  const frames: { draft: string; tags: string[] }[] = [];

  function Probe() {
    const search = controller.useSearchController();
    current = search;
    navigate = router.useNavigate();
    const inputRef = React.useRef<HTMLInputElement>(null);

    React.useLayoutEffect(() => {
      frames.push({
        draft: inputRef.current?.value ?? "",
        tags: Array.from(
          window.document.querySelectorAll('button[aria-label^="убрать "]'),
          (button) => button.getAttribute("aria-label") ?? "",
        ),
      });
    });

    return React.createElement(
      React.Fragment,
      null,
      React.createElement(field.QueryField, {
        loading: search.fetching,
        editor: search.editor,
        suggestions: search.suggestions,
        inputRef,
        onEdit: search.edit,
        onCommit: search.commit,
      }),
      React.createElement(
        React.Profiler,
        {
          id: "results",
          onRender: (_id, _phase, duration) => {
            durations.push(duration);
          },
        },
        React.createElement(results.SearchResults, {
          groups: search.groups,
          terms: search.terms,
          tokens: search.tokens,
          openLine: search.openLine,
          active: search.active,
          unused: search.unused,
        }),
      ),
    );
  }

  return {
    window,
    current: () => {
      assert.ok(current);

      return current;
    },
    durations: () => durations.splice(0),
    frames: () => frames.splice(0),
    progress: () => window.document.querySelector(".search-loading"),
    async mount() {
      await React.act(async () => root.render(null));
      client.clear();

      await React.act(async () =>
        root.render(
          React.createElement(
            query.QueryClientProvider,
            { client },
            React.createElement(
              router.MemoryRouter,
              {
                initialEntries: [`/find?${new URLSearchParams({ q: QUERY })}`],
                future: {
                  v7_startTransition: true,
                  v7_relativeSplatPath: true,
                },
              },
              React.createElement(Probe),
            ),
          ),
        ),
      );

      await this.pause(30);
    },
    async pause(ms: number) {
      await React.act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
      });
    },
    async type(value: string, inputType = "insertFromPaste") {
      const input = window.document.querySelector("input");
      assert.ok(input);

      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;

      assert.ok(setter);

      await React.act(async () => {
        input.focus();
        input.click();
      });

      await React.act(async () => {
        setter.call(input, value);

        input.dispatchEvent(
          new window.InputEvent("input", {
            bubbles: true,
            inputType,
            data: value,
          }),
        );
      });
    },
    async enter() {
      await this.key("Enter");
    },
    async go(delta: number) {
      const move = navigate;
      assert.ok(move);
      await React.act(async () => move(delta));
      await this.pause(30);
    },
    async key(
      key: string,
      options: Pick<
        KeyboardEventInit,
        "isComposing" | "ctrlKey" | "metaKey" | "altKey"
      > = {},
    ) {
      const input = window.document.querySelector("input");
      assert.ok(input);

      const event = new window.KeyboardEvent("keydown", {
        ...options,
        key,
        bubbles: true,
        cancelable: true,
      });

      await React.act(async () => input.dispatchEvent(event));
      await this.pause(30);

      return event.defaultPrevented;
    },
    async respond(callback: () => void) {
      await React.act(callback);
      await this.pause(30);
    },
    async remount() {
      await this.mount();
    },
    async close() {
      await React.act(async () => root.unmount());
      client.clear();
      await window.happyDOM.abort();

      for (const [key, descriptor] of original) {
        if (descriptor) {
          Object.defineProperty(
            globalThis,
            key,
            descriptor,
          );
        }

        else {
          Reflect.deleteProperty(globalThis, key);
        }
      }
    },
  };
}

describe("search field interaction", () => {
  let harness: Awaited<ReturnType<typeof createHarness>>;
  const requests: string[] = [];

  let suggestHandler:
    ((url: string, signal?: AbortSignal) => Promise<Response>) | undefined;

  let searchHandler: (() => Promise<Response>) | undefined;
  let source = "";

  before(async () => {
    harness = await createHarness();
  });

  beforeEach(async () => {
    requests.length = 0;
    suggestHandler = undefined;
    searchHandler = undefined;
    source = "";

    mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        requests.push(url);

        if (url.startsWith("/api/search/suggest") && suggestHandler) {
          return suggestHandler(url, init?.signal ?? undefined);
        }

        if (url.startsWith("/api/search?") && searchHandler) {
          return searchHandler();
        }

        if (url.includes("/file-exports?")) {
          return Response.json({ items: [], total: 0, page: 0, pageSize: 50 });
        }

        if (url.includes("/source?")) {
          return Response.json({
            absPath: "/root/repo-index.ts",
            text: source,
            startLine: 1,
          });
        }

        return Response.json(
          url.startsWith("/api/search/suggest")
            ? {
                items: [],
                emptyLabel: "ничего не найдено",
                overflowNote: "",
                nextCursor: null,
              }
            : {
                groups: source
                  ? [
                      {
                        world: "nodejs",
                        repo: "nodejs",
                        path: "src/code-index/file-graph/repo/repo-index.ts",
                        hits: [
                          {
                            world: "nodejs",
                            repo: "nodejs",
                            path: "src/code-index/file-graph/repo/repo-index.ts",
                            line: 1,
                            text: "snapshotName",
                          },
                        ],
                      },
                    ]
                  : [],
                total: source ? 1 : 0,
                page: 0,
                pageSize: 50,
                unit: "hits",
              },
        );
      },
    );

    await harness.mount();
    requests.length = 0;
  });

  afterEach(() => mock.restoreAll());

  after(async () => {
    await harness.close();
  });

  it("pasting a symbol does not request search or suggestions; Enter submits it", async () => {
    await harness.type("selectIndexChange");
    await harness.pause(350);

    assert.equal(harness.current().editor.draft, "selectIndexChange");
    assert.equal(requests.length, 0);

    assert.doesNotMatch(
      harness.window.document.body.textContent,
      /загрузка подсказок/,
    );

    await harness.enter();

    const searches = requests.filter((url) => url.startsWith("/api/search?"));

    assert.equal(searches.length, 1);

    assert.match(
      new URL(searches[0], "http://local").searchParams.get("q") ?? "",
      /selectIndexChange/,
    );

    assert.equal(
      new URL(searches[0], "http://local").searchParams.has("draft"),
      false,
    );
  });

  it("keeps single spaces and commits a phrase before the system replaces two spaces with a period", async () => {
    const tokens = harness.current().editor.tokens;
    await harness.type("hello");
    await harness.key(" ");
    assert.equal(harness.current().editor.draft, "hello");
    assert.deepEqual(harness.current().editor.tokens, tokens);

    await harness.type("hello ");
    assert.equal(harness.current().editor.draft, "hello ");
    assert.deepEqual(harness.current().editor.tokens, tokens);

    await harness.type("hello world ");
    assert.equal(harness.current().editor.draft, "hello world ");
    assert.deepEqual(harness.current().editor.tokens, tokens);

    const prevented = await harness.key(" ");

    if (!prevented) {
      // Системная автозамена выполняется только при разрешённом вводе пробела.
      await harness.type("hello world. ");
    }

    assert.equal(prevented, true);
    assert.equal(harness.current().editor.draft, "");

    assert.deepEqual(harness.current().editor.tokens, [
      ...tokens,
      { kind: "term", value: "hello world" },
    ]);

    assert.ok(
      harness.window.document.querySelector(
        'button[aria-label="убрать hello world"]',
      ),
    );

    assert.equal(requests.length, 0);
    await harness.enter();
    assert.ok(harness.current().terms.includes("hello world"));
    await harness.go(-1);
    assert.deepEqual(harness.current().editor.tokens, tokens);
    await harness.go(1);
    assert.equal(harness.current().editor.tokens.at(-1)?.value, "hello world");
  });

  for (const inputType of ["insertText", "insertReplacementText"]) {
    for (const [draft, tag] of [
      ["hello world", "убрать hello world"],
      ["репо:next repo", "убрать репо next repo"],
    ]) {
      it(`removes an automatic trailing period and creates ${tag} via ${inputType}`, async () => {
        const tokens = harness.current().editor.tokens;
        await harness.type(`${draft} `, "insertText");
        const previous = harness.current().editor.draft;
        await harness.type(`${previous.slice(0, -1)}. `, inputType);
        assert.equal(harness.current().editor.draft, "");
        assert.equal(harness.current().editor.pending, null);
        assert.equal(harness.current().editor.tokens.length, tokens.length + 1);

        assert.ok(
          harness.window.document.querySelector(`button[aria-label="${tag}"]`),
        );

        assert.equal(requests.length, 0);
      });
    }
  }

  for (const [previous, inputType] of [
    ["hello world.", "insertText"],
    ["hello world ", "insertFromPaste"],
    ["hello world ", "insertFromDrop"],
  ]) {
    it(`preserves literal trailing punctuation after ${previous} via ${inputType}`, async () => {
      const tokens = harness.current().editor.tokens;
      await harness.type(previous, "insertText");
      await harness.type("hello world. ", inputType);
      assert.deepEqual(harness.current().editor.tokens, tokens);
      assert.equal(harness.current().editor.draft, "hello world. ");
    });
  }

  it("inserts the separator at the caret and keeps the remaining text editable", async () => {
    const tokens = harness.current().editor.tokens;
    await harness.type("hello world");
    const input = harness.window.document.querySelector("input");
    assert.ok(input);
    input.setSelectionRange(6, 6);

    assert.equal(await harness.key(" "), true);

    assert.deepEqual(harness.current().editor.tokens, [
      ...tokens,
      { kind: "term", value: "hello" },
    ]);

    assert.equal(harness.current().editor.draft, "world");
    assert.equal(requests.length, 0);
  });

  it("leaves selected text, composition and modified spaces to the input", async () => {
    const tokens = harness.current().editor.tokens;
    await harness.type("hello world ");
    const input = harness.window.document.querySelector("input");
    assert.ok(input);
    input.setSelectionRange(6, 11);
    assert.equal(await harness.key(" "), false);
    assert.deepEqual(harness.current().editor.tokens, tokens);
    input.setSelectionRange(input.value.length, input.value.length);

    for (const options of [
      { isComposing: true },
      { ctrlKey: true },
      { metaKey: true },
      { altKey: true },
    ]) {
      assert.equal(await harness.key(" ", options), false);
      assert.deepEqual(harness.current().editor.tokens, tokens);
      assert.equal(harness.current().editor.draft, "hello world ");
    }
  });

  for (const [draft, tag] of [
    ["selectIndexChange", "убрать selectIndexChange"],
    ["hello world", "убрать hello world"],
    ["репо:next-repo", "убрать репо next-repo"],
    ["репо:next repo", "убрать репо next repo"],
  ]) {
    it(`turns ${draft} into a tag in every committed frame`, async () => {
      let finish: ((response: Response) => void) | undefined;

      searchHandler = () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        });

      await harness.type(draft);
      harness.frames();
      await harness.enter();
      const frames = harness.frames();

      assert.ok(frames.length > 0);

      assert.ok(
        frames.every((frame) => frame.draft === "" && frame.tags.includes(tag)),
        JSON.stringify(frames),
      );

      assert.equal(harness.current().fetching, true);
      assert.ok(harness.progress());

      assert.equal(
        harness.window.document
          .querySelector("input")
          ?.getAttribute("aria-busy"),
        "true",
      );

      assert.ok(
        harness.window.document.querySelector('button[aria-label="очистить"]'),
      );

      assert.equal(
        requests.filter((url) => url.startsWith("/api/search?")).length,
        1,
      );

      const respond = finish;
      assert.ok(respond);

      await harness.respond(() =>
        respond(
          Response.json({
            groups: [],
            total: 0,
            page: 0,
            pageSize: 50,
            unit: "hits",
          }),
        ),
      );

      assert.ok(harness.frames().every((frame) => frame.tags.includes(tag)));
      assert.equal(harness.progress(), null);

      assert.equal(
        harness.window.document
          .querySelector("input")
          ?.getAttribute("aria-busy"),
        "false",
      );
    });
  }

  it("shows progress on initial load and refetch, and clears it after an error", async () => {
    let finish: ((response: Response) => void) | undefined;

    searchHandler = () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      });

    await harness.remount();
    assert.ok(harness.progress());
    assert.equal(harness.current().pending, true);
    const initial = finish;
    assert.ok(initial);

    await harness.respond(() =>
      initial(
        Response.json({
          groups: [],
          total: 1_234_562,
          page: 0,
          pageSize: 50,
          unit: "hits",
        }),
      ),
    );

    assert.equal(harness.progress(), null);

    assert.equal(
      harness.current().totalLabel,
      "1\u00a0234\u00a0562 совпадения",
    );

    assert.equal(harness.current().pageLabel, "1 / 24\u00a0692");
    await harness.enter();
    assert.ok(harness.progress());
    assert.equal(harness.current().pending, false);
    const repeat = finish;
    assert.ok(repeat);
    assert.notEqual(repeat, initial);

    await harness.respond(() =>
      repeat(Response.json({ message: "Поиск недоступен" }, { status: 500 })),
    );

    assert.equal(harness.progress(), null);
    assert.equal(harness.current().fetching, false);
    assert.equal(harness.current().error?.message, "Поиск недоступен");
  });

  it("restores tags on back and forward after Enter", async () => {
    await harness.type("next-term");
    await harness.enter();
    await harness.type("unfinished");

    assert.equal(
      requests.filter((url) => url.startsWith("/api/search?")).length,
      1,
    );

    await harness.go(-1);

    assert.equal(harness.current().editor.draft, "");

    assert.equal(
      harness
        .current()
        .editor.tokens.some((token) => token.value === "next-term"),
      false,
    );

    await harness.go(1);

    assert.equal(harness.current().editor.draft, "");

    assert.ok(
      harness
        .current()
        .editor.tokens.some((token) => token.value === "next-term"),
    );
  });

  it("keeps the filter dropdown and typed value through loading and an empty response", async () => {
    const replies: ((response: Response) => void)[] = [];

    suggestHandler = async () =>
      new Promise<Response>((resolve) => {
        replies.push(resolve);
      });

    await harness.type("файл:");
    await harness.pause(350);
    assert.equal(replies.length, 1);

    assert.equal(
      harness.window.document
        .querySelector("input")
        ?.getAttribute("aria-expanded"),
      "true",
    );

    await harness.respond(() =>
      replies[0](
        Response.json({
          items: [
            {
              id: "file:nodejs:nodejs:src/a.ts",
              kind: "file",
              label: "src/a.ts",
              hint: "nodejs / nodejs",
              value: "src/a.ts",
            },
          ],
          emptyLabel: "",
          overflowNote: "",
          nextCursor: null,
        }),
      ),
    );

    assert.equal(
      harness.window.document
        .querySelector("input")
        ?.getAttribute("aria-expanded"),
      "true",
    );

    await harness.type("repo");
    await harness.pause(350);
    assert.equal(replies.length, 2);
    assert.match(harness.window.document.body.textContent, /src\/a.ts/);

    await harness.respond(() =>
      replies[1](
        Response.json({
          items: [],
          emptyLabel: "ничего не найдено",
          overflowNote: "",
          nextCursor: null,
        }),
      ),
    );

    assert.equal(
      harness.window.document
        .querySelector("input")
        ?.getAttribute("aria-expanded"),
      "true",
    );

    assert.equal(harness.window.document.querySelector("input")?.value, "repo");
    assert.match(harness.window.document.body.textContent, /ничего не найдено/);
    assert.ok(requests.every((url) => url.startsWith("/api/search/suggest?")));
    const params = new URL(requests[1], "http://local").searchParams;
    assert.equal(params.get("kind"), "file");
    assert.equal(params.get("value"), "repo");
    assert.equal(params.has("draft"), false);
    await harness.key("Escape");
    assert.equal(harness.window.document.querySelector("input")?.value, "repo");
  });

  for (const [kind, label, value] of [
    ["world", "индекс:", "next-index"],
    ["repo", "репо:", "next-repo"],
    ["file", "файл:", "src/next.ts"],
  ] as const) {
    it(`keeps ${kind} values open after choosing its filter`, async () => {
      let reply: ((response: Response) => void) | undefined;

      suggestHandler = async () =>
        new Promise<Response>((resolve) => {
          reply = resolve;
        });

      await harness.type(label.slice(0, -1));

      const predicate = Array.from(
        harness.window.document.querySelectorAll('[role="option"]'),
      ).find((option) => option.textContent.startsWith(label));

      assert.ok(predicate instanceof harness.window.HTMLElement);
      await harness.respond(() => predicate.click());

      const input = harness.window.document.querySelector("input");
      assert.ok(input);
      assert.equal(harness.current().editor.pending, kind);
      assert.equal(input.getAttribute("aria-expanded"), "true");
      assert.equal(harness.window.document.activeElement, input);

      assert.match(
        harness.window.document.body.textContent,
        /загрузка подсказок/,
      );

      await harness.pause(350);
      assert.equal(requests.length, 1);

      assert.equal(
        new URL(requests[0], "http://local").searchParams.get("kind"),
        kind,
      );

      const respond = reply;
      assert.ok(respond);

      await harness.respond(() =>
        respond(
          Response.json({
            items: [
              { id: `${kind}:${value}`, kind, label: value, value, hint: "" },
            ],
            emptyLabel: "",
            overflowNote: "",
            nextCursor: null,
          }),
        ),
      );

      assert.equal(input.getAttribute("aria-expanded"), "true");
      const option = harness.window.document.querySelector('[role="option"]');
      assert.ok(option instanceof harness.window.HTMLElement);
      assert.equal(option.textContent, value);
      await harness.respond(() => option.click());

      assert.equal(harness.current().editor.pending, null);

      assert.ok(
        harness
          .current()
          .editor.tokens.some(
            (token) => token.kind === kind && token.value === value,
          ),
      );

      assert.equal(input.getAttribute("aria-expanded"), "false");

      assert.equal(
        requests.filter((url) => url.startsWith("/api/search?")).length,
        0,
      );
    });
  }

  function suggestionPage(values: string[], nextCursor: string | null) {
    return Response.json({
      items: values.map((value) => ({
        id: `file:${value}`,
        kind: "file",
        label: value,
        hint: "nodejs / nodejs",
        value,
      })),
      emptyLabel: "",
      overflowNote: "",
      nextCursor,
    });
  }

  async function scrollSuggestions() {
    const popup =
      harness.window.document.querySelector('[role="listbox"]')?.parentElement;

    assert.ok(popup);

    await harness.respond(() =>
      popup.dispatchEvent(new harness.window.Event("scroll")),
    );
  }

  it("appends scroll pages, retains options after a next-page error and retries the same cursor", async () => {
    let attempts = 0;
    const cursors: (string | null)[] = [];

    suggestHandler = async (url) => {
      const cursor = new URL(url, "http://local").searchParams.get("cursor");
      cursors.push(cursor);

      if (cursor === null) {
        return suggestionPage(["src/a.ts", "src/b.ts"], "next-page");
      }

      attempts += 1;

      return attempts === 1
        ? Response.json(
            { message: "следующая порция недоступна" },
            { status: 500 },
          )
        : suggestionPage(["src/c.ts"], null);
    };

    await harness.type("файл:src");
    await harness.pause(350);
    await harness.pause(30);

    assert.equal(
      harness.window.document.querySelectorAll('[role="option"]').length,
      2,
    );

    await scrollSuggestions();

    assert.match(
      harness.window.document.body.textContent,
      /следующая порция недоступна/,
    );

    assert.equal(
      harness.window.document.querySelectorAll('[role="option"]').length,
      2,
    );

    assert.equal(
      harness.window.document
        .querySelector("input")
        ?.getAttribute("aria-expanded"),
      "true",
    );

    const retry = Array.from(
      harness.window.document.querySelectorAll("button"),
    ).find((button) => button.textContent === "повторить загрузку подсказок");

    assert.ok(retry);
    await harness.respond(() => retry.click());
    assert.deepEqual(cursors, [null, "next-page", "next-page"]);

    assert.equal(
      harness.window.document.querySelectorAll('[role="option"]').length,
      3,
    );

    assert.match(
      harness.window.document.body.textContent,
      /все подсказки загружены/,
    );

    await scrollSuggestions();
    assert.equal(cursors.length, 3);
    await harness.key("ArrowDown");
    const input = harness.window.document.querySelector("input");
    const highlightedId = input?.getAttribute("aria-activedescendant");
    assert.ok(highlightedId);

    const highlightedValue =
      harness.window.document.getElementById(highlightedId)?.textContent;

    await harness.enter();
    assert.equal(harness.current().editor.pending, null);

    assert.ok(
      harness
        .current()
        .editor.tokens.some(
          (token) =>
            token.kind === "file" && highlightedValue?.startsWith(token.value),
        ),
    );

    assert.equal(
      requests.filter((url) => url.startsWith("/api/search?")).length,
      0,
    );
  });

  it("keeps the first-page error and retry inside the real dropdown", async () => {
    let attempts = 0;

    suggestHandler = async () => {
      attempts += 1;

      return attempts === 1
        ? Response.json({ message: "подсказки недоступны" }, { status: 500 })
        : suggestionPage(["src/a.ts"], null);
    };

    await harness.type("файл:src");
    await harness.pause(350);
    await harness.pause(30);

    assert.equal(
      harness.window.document
        .querySelector("input")
        ?.getAttribute("aria-expanded"),
      "true",
    );

    assert.match(
      harness.window.document.body.textContent,
      /подсказки недоступны/,
    );

    const retry = harness.window.document.querySelector(
      '[role="alert"] button',
    );

    assert.ok(retry instanceof harness.window.HTMLElement);
    await harness.respond(() => retry.click());

    assert.equal(
      harness.window.document.querySelectorAll('[role="option"]').length,
      1,
    );

    assert.equal(attempts, 2);
  });

  it("loads the next page at the last keyboard option and selects an appended option", async () => {
    const cursors: (string | null)[] = [];

    suggestHandler = async (url) => {
      const cursor = new URL(url, "http://local").searchParams.get("cursor");
      cursors.push(cursor);

      return cursor === null
        ? suggestionPage(["src/a.ts", "src/b.ts"], "keyboard-cursor")
        : suggestionPage(["src/c.ts"], null);
    };

    await harness.type("файл:src");
    await harness.pause(350);
    await harness.pause(30);
    assert.deepEqual(cursors, [null]);
    await harness.key("ArrowDown");

    const firstHighlightedId = harness.window.document
      .querySelector("input")
      ?.getAttribute("aria-activedescendant");

    assert.ok(firstHighlightedId);

    assert.match(
      harness.window.document.getElementById(firstHighlightedId)?.textContent ??
        "",
      /^src\/a.ts/,
    );

    await harness.key("ArrowDown");
    assert.deepEqual(cursors, [null, "keyboard-cursor"]);

    assert.equal(
      harness.window.document.querySelectorAll('[role="option"]').length,
      3,
    );

    await harness.key("ArrowDown");

    const highlightedId = harness.window.document
      .querySelector("input")
      ?.getAttribute("aria-activedescendant");

    assert.ok(highlightedId);

    assert.match(
      harness.window.document.getElementById(highlightedId)?.textContent ?? "",
      /^src\/c.ts/,
    );

    await harness.enter();
    assert.equal(harness.current().editor.pending, null);

    assert.ok(
      harness
        .current()
        .editor.tokens.some(
          (token) => token.kind === "file" && token.value === "src/c.ts",
        ),
    );

    assert.equal(
      requests.filter((url) => url.startsWith("/api/search?")).length,
      0,
    );
  });

  it("cancels a scroll request on new input and never carries its cursor to that input", async () => {
    const seen: { value: string | null; cursor: string | null }[] = [];
    let obsoleteSignal: AbortSignal | undefined;
    let finish: ((response: Response) => void) | undefined;

    suggestHandler = async (url, signal) => {
      const params = new URL(url, "http://local").searchParams;
      seen.push({ value: params.get("value"), cursor: params.get("cursor") });

      if (params.has("cursor")) {
        obsoleteSignal = signal;

        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      }

      return params.get("value") === "new"
        ? suggestionPage(["new.ts"], null)
        : suggestionPage(["old.ts"], "old-cursor");
    };

    await harness.type("файл:old");
    await harness.pause(350);
    await harness.pause(30);
    await scrollSuggestions();
    assert.ok(obsoleteSignal);
    await harness.type("new");
    assert.equal(obsoleteSignal.aborted, true);
    assert.match(harness.window.document.body.textContent, /old.ts/);
    await scrollSuggestions();
    assert.equal(seen.length, 2);
    await harness.pause(350);
    await harness.pause(30);

    assert.deepEqual(seen, [
      { value: "old", cursor: null },
      { value: "old", cursor: "old-cursor" },
      { value: "new", cursor: null },
    ]);

    assert.ok(finish);

    await harness.respond(() =>
      finish?.(suggestionPage(["obsolete.ts"], null)),
    );

    assert.match(harness.window.document.body.textContent, /new.ts/);

    assert.doesNotMatch(
      harness.window.document.body.textContent,
      /obsolete.ts|old.ts/,
    );
  });

  it("keeps result rendering independent of typing into a populated source view", async (context) => {
    source = Array.from(
      { length: 400 },
      (_, index) => `export const value${index} = "snapshotName";`,
    ).join("\n");

    harness.durations();
    await harness.remount();
    await harness.pause(30);
    const initial = Math.max(...harness.durations());
    await harness.type("selectIndexChange");
    await harness.pause(350);
    const typing = Math.max(0, ...harness.durations());

    context.diagnostic(
      `400 source lines: initial render ${initial.toFixed(2)}ms, input update ${typing.toFixed(2)}ms`,
    );

    assert.ok(
      typing < initial / 10,
      `results render during input: ${typing.toFixed(2)}ms; initial: ${initial.toFixed(2)}ms`,
    );
  });

  it("selecting a filter hint keeps search idle; removing its tag starts search", async () => {
    suggestHandler = async () =>
      Response.json({
        items: [
          {
            id: "file:nodejs:nodejs:src/a.ts",
            kind: "file",
            label: "src/a.ts",
            hint: "nodejs / nodejs",
            value: "src/a.ts",
          },
        ],
        emptyLabel: "",
        overflowNote: "",
        nextCursor: null,
      });

    await harness.type("файл:src");
    await harness.pause(350);
    await harness.pause(30);
    const option = harness.window.document.querySelector('[role="option"]');
    assert.ok(option instanceof harness.window.HTMLElement);
    await harness.respond(() => option.click());

    assert.equal(harness.current().editor.pending, null);

    assert.ok(
      harness
        .current()
        .editor.tokens.some(
          (token) => token.kind === "file" && token.value === "src/a.ts",
        ),
    );

    assert.equal(
      requests.filter((url) => url.startsWith("/api/search?")).length,
      0,
    );

    assert.equal(
      harness.window.document
        .querySelector("input")
        ?.getAttribute("aria-expanded"),
      "false",
    );

    const remove = harness.window.document.querySelector(
      'button[aria-label="убрать файл src/a.ts"]',
    );

    assert.ok(remove instanceof harness.window.HTMLElement);
    harness.frames();
    await harness.respond(() => remove.click());

    assert.equal(
      requests.filter((url) => url.startsWith("/api/search?")).length,
      1,
    );

    const frames = harness.frames();
    assert.ok(frames.length > 0);

    assert.ok(
      frames.every((frame) => !frame.tags.includes("убрать файл src/a.ts")),
      JSON.stringify(frames),
    );
  });
});
