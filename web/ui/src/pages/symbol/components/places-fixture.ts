import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { SymbolPlace, SymbolPlacesPage } from "@/api/symbols/types";
import { createReactHarness } from "@/shared/test/react";
import type { SymbolListBody } from "../types/page";

const body: SymbolListBody = {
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
};

type PlaceInput = Pick<SymbolPlace, "role"> &
  Partial<SymbolPlace> & {
    text?: string;
  };

export function places(rows: PlaceInput[]): SymbolPlace[] {
  return rows.map(({ text, name = "Session", ...row }, index) => ({
    id: index + 1,
    position: 0,
    nth: 0,
    repo: "app",
    file: "uses.ts",
    line: index + 1,
    name,
    args: [],
    sourceError: null,
    source: {
      absPath: "/app/uses.ts",
      text: text ?? name,
      startLine: index + 1,
    },
    ...row,
  }));
}

export async function renderPlaces(
  t: TestContext,
  load: (params: URLSearchParams) => SymbolPlacesPage,
) {
  const h = await createReactHarness();
  t.after(() => h.close());
  const scroll = t.mock.method(h.window.Element.prototype, "scrollIntoView");

  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request) => {
      const params = new URL(String(input), "http://localhost").searchParams;

      return Response.json(load(params));
    },
  );

  const { SymbolTabs } = await import("./symbol-tabs");
  await h.render(h.React.createElement(SymbolTabs, { body }));

  const tab = h.container.querySelector(
    'button[aria-label="Места использования"]',
  );

  assert.ok(tab);

  const headings = () =>
    [...h.container.querySelectorAll("h3")].map((item) => item.textContent);

  return { ...h, tab, fetchMock, scroll, headings };
}
