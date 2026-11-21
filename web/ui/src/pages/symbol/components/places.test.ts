import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { createReactHarness } from "@/shared/test/react";

it("renders every usage role and reserves call forms for calls", async () => {
  const h = await createReactHarness();

  const items = [
    { role: "decl", args: [] },
    { role: "type", args: [] },
    { role: "ref", args: [] },
    { role: "call", args: [] },
    { role: "call", args: ["value"] },
  ].map((place, index) => ({
    ...place,
    id: index + 1,
    position: 0,
    nth: 0,
    repo: "app",
    file: "uses.ts",
    line: index + 1,
    name: "Session",
    sourceError: null,
    source: {
      absPath: "/app/uses.ts",
      text: "Session",
      startLine: index + 1,
    },
  }));

  const fetchMock = mock.method(
    globalThis,
    "fetch",
    async () =>
      Response.json({ items, total: items.length, page: 0, pageSize: 50 }),
  );

  try {
    const { Places } = await import("./places");

    await h.render(
      h.React.createElement(Places, {
        body: {
          world: "world",
          repo: "app",
          decl: {
            repo: "app",
            file: "types.ts",
            symbol: "Session",
            name: "Session",
            line: 1,
            role: "decl",
            originFile: null,
            originSymbol: null,
            originRepo: null,
            lineStart: 1,
            lineEnd: 1,
          },
        },
      }),
    );

    await h.waitFor(
      () => h.container.textContent?.includes("мест: 5") === true,
    );

    assert.deepEqual(
      [...h.container.querySelectorAll("h3")].map((item) => item.textContent),
      ["Session", "Session()", "Session(value)"],
    );

    assert.equal(h.container.querySelectorAll("section").length, 3);
    assert.equal(h.container.querySelectorAll("pre").length, 5);
  }

  finally {
    fetchMock.mock.restore();
    await h.close();
  }
});
