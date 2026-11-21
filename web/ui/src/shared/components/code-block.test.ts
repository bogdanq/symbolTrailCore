import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createReactHarness } from "@/shared/test/react";
import type { CodeMark } from "./code-block";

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
