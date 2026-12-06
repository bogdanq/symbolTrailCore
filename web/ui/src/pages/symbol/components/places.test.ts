import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { createReactHarness } from "@/shared/test/react";

it("shows role counts and keeps matching names in separate role groups", async () => {
  const h = await createReactHarness();

  const items = [
    { role: "call", args: [] },
    { role: "call", args: ["value"] },
    { role: "decl", args: [] },
    { role: "type", args: [] },
    { role: "ref", args: [] },
  ].map((place, index) => ({
    ...place,
    id: index + 1,
    position: 0,
    nth: 0,
    repo: "app",
    file: "uses.ts",
    line: index + 1,
    name: "Session",
    ...(index === 1 ? { viaType: true, column: "Session(); ".length + 1 } : {}),
    sourceError: null,
    source: {
      absPath: "/app/uses.ts",
      text: index === 1 ? "Session(); Session(value)" : "Session",
      startLine: index + 1,
    },
  }));

  const fetchMock = mock.method(
    globalThis,
    "fetch",
    async () =>
      Response.json({
        items,
        total: 1_237,
        page: 0,
        pageSize: 50,
        roleCounts: { decl: 1, type: 1, ref: 1, call: 1_234 },
      }),
  );

  try {
    const { SymbolTabs } = await import("./symbol-tabs");

    await h.render(
      h.React.createElement(SymbolTabs, {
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

    const tab = h.container.querySelector(
      'button[aria-label="Места использования"]',
    );

    assert.ok(tab);
    assert.ok(tab.closest('[role="toolbar"]'));
    await h.waitFor(() => tab.hasAttribute("aria-describedby"));

    const summaryId = tab.getAttribute("aria-describedby");
    const summary = tab.ownerDocument.getElementById(summaryId ?? "");
    assert.ok(summary && tab.contains(summary));

    assert.deepEqual(
      [...summary.children].map((item) => item.textContent),
      [
        "вызовов 1\u00a0234",
        "объявлений 1",
        "ссылок на тип 1",
        "ссылок на значение 1",
      ],
    );

    assert.deepEqual(
      [...h.container.querySelectorAll("h3")].map((item) => item.textContent),
      [
        "Session() · вызов",
        "Session(value) · вызов",
        "Session · объявление",
        "Session · ссылка на тип",
        "Session · ссылка на значение",
      ],
    );

    assert.equal(h.container.querySelectorAll("section").length, 5);
    assert.equal(h.container.querySelectorAll("pre").length, 5);

    const inherited = [...h.container.querySelectorAll("p")].filter(
      ({ textContent }) => textContent === "Через поле типа",
    );

    assert.equal(inherited.length, 1);

    const marked = inherited[0].parentElement?.querySelector("mark.opened");
    const code = marked?.closest("code");
    assert.ok(marked && code);
    assert.equal(marked.textContent, "Session");

    const before = marked.ownerDocument.createRange();
    before.selectNodeContents(code);
    before.setEndBefore(marked);
    assert.match(before.toString(), /Session\(\); $/);
  }

  finally {
    fetchMock.mock.restore();
    await h.close();
  }
});
