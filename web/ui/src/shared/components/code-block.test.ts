import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChainRow } from "@/api/chain/types";
import { fileMarks } from "@/pages/file/utils/view";
import { createReactHarness } from "@/shared/test/react";
import type { CodeMark } from "./code-block";

it("highlights TypeScript and JSX syntax in signatures", async () => {
  const h = await createReactHarness();
  const { CodeSignature } = await import("./code-signature");

  try {
    for (const [path, signature, token] of [
      ["a.mts", "function value(): number", "function"],
      ["a.cts", "function value(): number", "function"],
      ["a.jsx", "function view(node = <span />)", "span"],
      ["a.tsx", "function view(node = <span />)", "span"],
    ]) {
      await h.render(h.React.createElement(CodeSignature, { path, signature }));

      const tokens = [
        ...h.container.querySelectorAll("code .token[style*='color']"),
      ];

      assert.ok(
        tokens.some((item) => item.textContent === token),
        path,
      );
    }
  }

  finally {
    await h.close();
  }
});

it("opens a symbol page from a source popup with a highlighted signature", async () => {
  const h = await createReactHarness();
  const { CodeBlock } = await import("./code-block");
  const file = "src/file.ts";
  const fileLocation = "/w/work/r/app/f/src/file.ts";

  const decl: ChainRow = {
    repo: "app",
    file,
    role: "decl",
    name: "foo",
    symbol: "foo",
    line: 1,
    lineStart: 1,
    lineEnd: 3,
    originFile: null,
    originSymbol: null,
    originRepo: null,
    signature: "function foo(\n  count: number,\n): number",
  };

  const call: ChainRow = {
    ...decl,
    role: "call",
    name: "bar",
    symbol: "call/bar",
    line: 2,
    signature: undefined,
    originRepo: "library",
    originFile: "src/other.ts",
    originSymbol: "bar",
  };

  const unknown: ChainRow = {
    ...call,
    name: "unknown",
    symbol: "call/unknown",
    originSymbol: null,
  };

  const marks = fileMarks(
    [decl, call, unknown],
    "work",
    decl.repo,
    file,
  );

  function Page() {
    const location = h.router.useLocation();

    return location.pathname === fileLocation
      ? h.React.createElement(CodeBlock, {
          code: "foo\nbar()",
          path: file,
          marks,
        })
      : h.React.createElement(
          "output",
          null,
          location.pathname + location.search,
        );
  }

  async function clickMarker(label: string) {
    const marker = [...h.container.querySelectorAll("button")].find(
      (button) => button.getAttribute("aria-label") === label,
    );

    assert.ok(marker);
    await h.React.act(async () => marker.click());
  }

  function detailsLinks() {
    const links = [...h.window.document.querySelectorAll("a")];

    return links.filter((link) => link.textContent === "Подробнее о символе");
  }

  try {
    await h.render(
      h.React.createElement(
        h.router.MemoryRouter,
        { initialEntries: [fileLocation] },
        h.React.createElement(Page),
      ),
    );

    await clickMarker("foo");
    const signature = h.window.document.querySelector("figure code");
    assert.equal(signature?.textContent, decl.signature);

    assert.equal(
      signature?.querySelector(".token[style*='color']")?.textContent,
      "function",
    );

    const [detailsLink] = detailsLinks();
    const metadata = h.window.document.querySelector("[role='dialog'] dl");
    assert.ok(detailsLink);
    assert.ok(metadata);

    assert.ok(
      detailsLink.compareDocumentPosition(metadata) &
        h.window.Node.DOCUMENT_POSITION_FOLLOWING,
    );

    assert.equal(
      detailsLink.getAttribute("href"),
      "/w/work/r/app/s?file=src%2Ffile.ts&symbol=foo&line=1",
    );

    await clickMarker("bar, unknown");
    const links = detailsLinks();
    assert.equal(links.length, 1);
    const [link] = links;
    assert.ok(link);
    await h.React.act(async () => link.click());

    assert.equal(
      h.container.querySelector("output")?.textContent,
      "/w/work/r/library/s?file=src%2Fother.ts&symbol=bar",
    );
  }

  finally {
    await h.close();
  }
});

describe("CodeBlock updates", () => {
  it("uses the latest line callback without freezing navigation or read-only mode", async () => {
    const h = await createReactHarness();
    const { CodeBlock } = await import("./code-block");
    const calls: string[] = [];
    const props = { code: "const foo = 1;", path: "a.ts" };

    async function click() {
      const line = h.container.querySelector("#line-a-ts-1");
      assert.ok(line);

      await h.React.act(async () =>
        line.dispatchEvent(new h.window.MouseEvent("click", { bubbles: true })),
      );
    }

    try {
      await h.render(
        h.React.createElement(CodeBlock, {
          ...props,
          onLine: (line) => calls.push(`first:${line}`),
        }),
      );

      await click();

      await h.render(
        h.React.createElement(CodeBlock, {
          ...props,
          onLine: (line) => calls.push(`next:${line}`),
        }),
      );

      await click();
      assert.deepEqual(calls, ["first:1", "next:1"]);
      await h.render(h.React.createElement(CodeBlock, props));
      await click();
      assert.deepEqual(calls, ["first:1", "next:1"]);
      const line = h.container.querySelector("#line-a-ts-1");

      assert.doesNotMatch(
        line?.getAttribute("style") ?? "",
        /cursor:\s*pointer/,
      );

      await h.render(
        h.React.createElement(CodeBlock, {
          ...props,
          onLine: (number) => calls.push(`restored:${number}`),
        }),
      );

      await click();
      assert.deepEqual(calls, ["first:1", "next:1", "restored:1"]);
    }

    finally {
      await h.close();
    }
  });

  it("updates text, source windows, active ranges, search matches and fact marks", async () => {
    const h = await createReactHarness();
    const { CodeBlock } = await import("./code-block");

    const lines = [
      { line: 10, text: "const foo = 1;" },
      { line: 20, text: "foo();" },
    ];

    const mark: CodeMark = {
      line: 10,
      tone: "decl",
      row: {
        repo: "app",
        file: "a.ts",
        line: 10,
        role: "decl",
        name: "foo",
        symbol: "foo",
        originFile: null,
        originRepo: null,
        originSymbol: null,
        lineStart: null,
        lineEnd: null,
      },
    };

    try {
      await h.render(
        h.React.createElement(CodeBlock, {
          lines,
          path: "a.ts",
          terms: ["foo"],
          marks: [mark],
        }),
      );

      assert.equal(h.container.querySelectorAll("mark.search-hit").length, 2);
      assert.ok(h.container.querySelector("button[aria-label='foo']"));

      await h.render(
        h.React.createElement(CodeBlock, {
          lines,
          path: "a.ts",
          activeLine: 20,
          column: 1,
          span: 3,
          terms: ["const"],
        }),
      );

      assert.equal(
        h.container.querySelector("mark.opened")?.textContent,
        "foo",
      );

      assert.equal(
        h.container.querySelector("mark.search-hit")?.textContent,
        "const",
      );

      assert.equal(h.container.querySelectorAll("mark.search-hit").length, 1);
      assert.equal(h.container.querySelector("button[aria-label='foo']"), null);

      assert.match(
        h.container.querySelector("#line-a-ts-20")?.getAttribute("style") ?? "",
        /background-color:/,
      );

      await h.render(
        h.React.createElement(CodeBlock, {
          lines: [{ line: 30, text: "const bar = 2;" }],
          path: "b.ts",
        }),
      );

      assert.equal(h.container.querySelector("#line-a-ts-20"), null);

      assert.ok(
        h.container
          .querySelector("#line-b-ts-30")
          ?.textContent?.includes("bar"),
      );

      assert.equal(h.container.querySelector("mark.opened"), null);

      await h.render(
        h.React.createElement(CodeBlock, { code: "", path: "empty.ts" }),
      );

      assert.equal(h.container.querySelectorAll(".code-line").length, 1);
      assert.ok(h.container.querySelector("#line-empty-ts-1"));
    }

    finally {
      await h.close();
    }
  });
});
