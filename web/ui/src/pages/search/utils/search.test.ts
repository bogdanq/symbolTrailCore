import assert from "node:assert/strict";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, it, mock } from "node:test";
import { searchResultsOptions } from "@/pages/search/queries/results";
import { createSearchDebounce } from "@/pages/search/utils/debounce";
import {
  applyDraft,
  applySuggestion,
  removeToken,
  submitEditor,
} from "@/pages/search/utils/editor";
import {
  localSuggestions,
  suggestionRequest,
} from "@/pages/search/utils/suggestions";
import {
  activeTerms,
  committedParams,
  editorFromParams,
  editorParams,
} from "@/shared/search/model";
import { hrefForHit } from "@/shared/search/query";

afterEach(() => mock.restoreAll());

describe("search editor and query state", () => {
  it("debounces suggestion input for 300ms and cancels obsolete updates", (context) => {
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const published: { value: string; immediate: boolean }[] = [];

    const debounce = createSearchDebounce((value, immediate) => {
      published.push({ value, immediate });
    });

    debounce.schedule("f");
    context.mock.timers.tick(200);
    debounce.schedule("foo");
    context.mock.timers.tick(299);
    assert.deepEqual(published, []);
    context.mock.timers.tick(1);
    assert.deepEqual(published, [{ value: "foo", immediate: false }]);
    debounce.schedule("bar");
    debounce.flush("bar");
    assert.deepEqual(published[1], { value: "bar", immediate: true });
    context.mock.timers.tick(300);
    assert.equal(published.length, 2);
    debounce.schedule("obsolete");
    debounce.cancel();
    context.mock.timers.tick(300);
    assert.equal(published.length, 2);
  });

  it("keeps pending filters local and restores only the submitted query from a URL", () => {
    const state = applyDraft(
      { tokens: [], pending: null, draft: "" },
      "индекс:alpha  репо:web  файл:src/a",
    );

    const restored = editorFromParams(editorParams(state));

    assert.deepEqual(restored.tokens, state.tokens);
    assert.equal(restored.pending, null);
    assert.equal(restored.draft, "");
    assert.deepEqual(activeTerms(restored), []);

    assert.deepEqual(submitEditor(state).tokens, [
      { kind: "world", value: "alpha" },
      { kind: "repo", value: "web" },
      { kind: "file", value: "src/a" },
    ]);
  });

  it("keeps the draft separate until Enter commits it without duplication", () => {
    const state = applyDraft(
      editorFromParams(new URLSearchParams({ q: "world:alpha foo" })),
      "bar",
    );

    assert.deepEqual(activeTerms(state), ["foo", "bar"]);
    const committed = submitEditor(state);
    assert.deepEqual(activeTerms(committed), ["foo", "bar"]);
    assert.equal(editorParams(committed).get("q"), "world:alpha foo bar");
    assert.equal(editorParams(committed).has("draft"), false);
  });

  it("pastes phrases and filter values using two spaces as tag separators", () => {
    const state = applyDraft(
      { tokens: [], pending: null, draft: "" },
      "hello world  репо:my repo  файл:src/my file.ts  next phrase",
    );

    assert.deepEqual(state, {
      tokens: [
        { kind: "term", value: "hello world" },
        { kind: "repo", value: "my repo" },
        { kind: "file", value: "src/my file.ts" },
      ],
      pending: null,
      draft: "next phrase",
    });

    const submitted = submitEditor(state);
    const restored = editorFromParams(editorParams(submitted));
    assert.deepEqual(restored, submitted);
    assert.deepEqual(activeTerms(restored), ["hello world", "next phrase"]);
  });

  it("keeps spaces in a pending filter and commits it before the next phrase", () => {
    const pending = applyDraft(
      { tokens: [], pending: null, draft: "" },
      "репо:",
    );

    const typed = applyDraft(pending, "my repo ");

    assert.deepEqual(typed, {
      tokens: [],
      pending: "repo",
      draft: "my repo ",
    });

    const separated = applyDraft(typed, "my repo  hello world  ");

    assert.deepEqual(separated, {
      tokens: [
        { kind: "repo", value: "my repo" },
        { kind: "term", value: "hello world" },
      ],
      pending: null,
      draft: "",
    });

    assert.deepEqual(applyDraft(separated, "    "), separated);
  });

  it("preserves quotes, backslashes and predicate text inside submitted phrases", () => {
    for (const phrase of [
      'say "hello world"',
      "C:\\my folder\\file.ts",
      "hello repo:web world",
    ]) {
      const submitted = submitEditor(
        applyDraft({ tokens: [], pending: null, draft: "" }, phrase),
      );

      const restored = editorFromParams(editorParams(submitted));
      assert.deepEqual(restored.tokens, [{ kind: "term", value: phrase }]);

      const href = hrefForHit(submitted.tokens, {
        world: "alpha",
        repo: "web",
        path: "my folder/a.ts",
        line: 1,
      });

      const opened = editorFromParams(
        new URL(href, "http://local").searchParams,
      );

      assert.deepEqual(activeTerms(opened), [phrase]);

      assert.ok(
        opened.tokens.some(
          (token) => token.kind === "file" && token.value === "my folder/a.ts",
        ),
      );
    }
  });

  it("keeps legacy query words and malformed quoted text usable", () => {
    const legacy = editorFromParams(
      new URLSearchParams({ q: "world:alpha foo bar" }),
    );

    assert.deepEqual(legacy.tokens, [
      { kind: "world", value: "alpha" },
      { kind: "term", value: "foo" },
      { kind: "term", value: "bar" },
    ]);

    for (const text of ['"unfinished', '"invalid\\q"']) {
      const restored = editorFromParams(new URLSearchParams({ q: text }));
      assert.deepEqual(activeTerms(restored), [text]);
    }
  });

  it("handles words and predicate names locally; remote hints contain only filter context", () => {
    const state = editorFromParams(
      new URLSearchParams({ q: "world:nodejs snapshotName" }),
    );

    assert.equal(
      suggestionRequest(applyDraft(state, "selectIndexChange")),
      null,
    );

    assert.deepEqual(localSuggestions("selectIndexChange").items, []);
    assert.equal(localSuggestions("реп").items[0]?.value, "repo");
    const request = suggestionRequest(applyDraft(state, "репо:cpa"));
    assert.ok(request);
    const params = new URLSearchParams(request);

    assert.equal(params.get("q"), "world:nodejs");
    assert.equal(params.get("kind"), "repo");
    assert.equal(params.get("value"), "cpa");
    assert.equal(params.has("draft"), false);
    assert.equal(params.has("pending"), false);
  });

  it("typing leaves the submitted request unchanged; Enter and tag deletion change it", () => {
    const initial = editorFromParams(
      new URLSearchParams({ q: "world:alpha repo:web foo" }),
    );

    const typed = applyDraft(initial, "bar");

    assert.equal(
      committedParams(typed).toString(),
      committedParams(initial).toString(),
    );

    assert.equal(
      committedParams(submitEditor(typed)).get("q"),
      "world:alpha repo:web foo bar",
    );

    assert.equal(
      committedParams(removeToken(typed, 1)).get("q"),
      "world:alpha foo",
    );

    assert.equal(committedParams(removeToken(typed, 1)).has("draft"), false);
  });

  it("keeps results, query context and page visible until the replacement response arrives", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    let finishNext: (() => void) | undefined;

    const body = (term: string, page: number) => ({
      groups: [
        {
          world: "alpha",
          repo: "web",
          path: "a.js",
          hits: [
            { world: "alpha", repo: "web", path: "a.js", line: 1, text: term },
          ],
        },
      ],
      total: 120,
      page,
      pageSize: 50,
      unit: "hits",
    });

    mock.method(
      globalThis,
      "fetch",
      async (input: string | URL | Request) => {
        if (String(input).includes("q=old")) {
          return Response.json(body("old", 1));
        }

        return new Promise<Response>((resolve) => {
          finishNext = () => resolve(Response.json(body("new", 0)));
        });
      },
    );

    const observer = new QueryObserver(
      client,
      searchResultsOptions("q=old&page=1"),
    );

    const unsubscribe = observer.subscribe(() => {});

    try {
      await observer.refetch();
      observer.setOptions(searchResultsOptions("q=new&page=0"));
      const waiting = observer.getCurrentResult();

      assert.equal(waiting.status, "success");
      assert.equal(waiting.isFetching, true);
      assert.equal(waiting.isPlaceholderData, true);
      assert.equal(waiting.data?.query, "q=old");
      assert.equal(waiting.data?.page.page, 1);
      assert.equal(waiting.data?.page.groups[0]?.hits[0]?.text, "old");
      assert.ok(finishNext);
      finishNext();
      await observer.refetch();
      const replaced = observer.getCurrentResult();

      assert.equal(replaced.isPlaceholderData, false);
      assert.equal(replaced.data?.query, "q=new");
      assert.equal(replaced.data?.page.page, 0);
      assert.equal(replaced.data?.page.groups[0]?.hits[0]?.text, "new");
    }

    finally {
      unsubscribe();
      client.clear();
    }
  });

  it("keeps predicate suggestions and filter selection in the same editor", () => {
    const state = applySuggestion(
      { tokens: [], pending: null, draft: "" },
      {
        id: "predicate:repo",
        kind: "predicate",
        label: "репо:",
        hint: "",
        value: "repo",
        filter: "repo",
      },
    );

    const selected = applySuggestion(state, {
      id: "repo:alpha:web",
      kind: "repo",
      label: "web",
      hint: "alpha",
      value: "web",
    });

    assert.deepEqual(selected, {
      tokens: [{ kind: "repo", value: "web" }],
      pending: null,
      draft: "",
    });
  });

  it("preserves terms, scope and unused mode when opening a result line", () => {
    const state = editorFromParams(
      new URLSearchParams({ q: "world:alpha repo:web file:src foo" }),
    );

    const href = hrefForHit(
      state.tokens,
      { world: "alpha", repo: "web", path: "src/a.js", line: 24 },
      true,
    );

    const url = new URL(href, "http://local");

    assert.equal(url.pathname, "/find");

    assert.equal(
      url.searchParams.get("q"),
      "world:alpha repo:web file:src/a.js foo",
    );

    assert.equal(url.searchParams.get("line"), "24");
    assert.equal(url.searchParams.get("unused"), "prod");
    assert.equal(url.searchParams.has("page"), false);
  });
});
