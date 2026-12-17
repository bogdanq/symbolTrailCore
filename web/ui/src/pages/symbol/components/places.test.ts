import assert from "node:assert/strict";
import { it } from "node:test";
import { places, renderPlaces } from "./places-fixture";

it("shows role counts and keeps matching names in separate role groups", async (t) => {
  const h = await renderPlaces(t, () => ({
    items: places([
      { role: "call" },
      {
        role: "call",
        args: ["value"],
        viaType: true,
        column: "Session(); ".length + 1,
        text: "Session(); Session(value)",
      },
      { role: "decl" },
      { role: "type" },
      { role: "ref" },
    ]),
    total: 1_237,
    possibleTotal: 0,
    page: 0,
    pageSize: 50,
    roleCounts: { decl: 1, type: 1, ref: 1, call: 1_234 },
  }));

  assert.ok(h.tab.closest('[role="toolbar"]'));
  await h.waitFor(() => h.tab.hasAttribute("aria-describedby"));

  const summaryId = h.tab.getAttribute("aria-describedby");
  const summary = h.tab.ownerDocument.getElementById(summaryId ?? "");
  assert.ok(summary && h.tab.contains(summary));

  assert.deepEqual(
    [...summary.children].map((item) => item.textContent),
    [
      "вызовов 1\u00a0234",
      "объявлений 1",
      "ссылок на тип 1",
      "ссылок на значение 1",
    ],
  );

  assert.deepEqual(h.headings(), [
    "Session() · вызов",
    "Session(value) · вызов",
    "Session · объявление",
    "Session · ссылка на тип",
    "Session · ссылка на значение",
  ]);

  assert.equal(h.container.querySelectorAll("section").length, 5);
  assert.equal(h.container.querySelectorAll("pre").length, 5);
  assert.equal(h.fetchMock.mock.callCount(), 1);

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
});

it("separates direct calls from result calls and reads with their own targets", async (t) => {
  const h = await renderPlaces(t, () => ({
    items: places([
      { role: "call" },
      { role: "call", resultUsage: true, via: "save" },
      { role: "ref", name: "res", resultUsage: true, jsxAttr: "prop" },
      {
        role: "call",
        name: "run",
        resultUsage: true,
        candidates: { names: ["save", "remove"], complete: true },
      },
    ]),
    total: 4,
    possibleTotal: 0,
    page: 0,
    pageSize: 50,
    roleCounts: { decl: 0, type: 0, ref: 1, call: 3 },
    resultCounts: { decl: 0, type: 0, ref: 1, call: 2 },
  }));

  await h.waitFor(() => h.container.querySelectorAll("pre").length === 4);

  assert.match(h.tab.textContent ?? "", /вызовов 1/);
  assert.match(h.tab.textContent ?? "", /использований результата 3/);

  assert.deepEqual(h.headings(), [
    "Session() · вызов",
    "Session() · вызов результата",
    "res · чтение результата",
    "run() · вызов результата",
  ]);

  assert.match(h.container.textContent ?? "", /via save/);
  assert.match(h.container.textContent ?? "", /JSX prop/);

  assert.match(h.container.textContent ?? "", /Возможные цели · save, remove/);
});

it("keeps candidate calls separate and pages them without moving exact uses", async (t) => {
  const requests: string[] = [];

  const h = await renderPlaces(t, (params) => {
    const possible = params.get("possible") === "1";
    const page = Number(params.get("page"));
    const name = possible ? "run" : "Session";
    requests.push(`${possible ? "possible" : "exact"}-${page}`);

    return {
      items: places([
        {
          id: possible ? page + 2 : 1,
          name,
          role: possible ? "call" : "ref",
          text: `${name}()`,
          candidates: possible
            ? { names: ["Session", "Other"], complete: page === 0 }
            : undefined,
        },
      ]),
      total: possible ? 51 : 1,
      possibleTotal: 51,
      page,
      pageSize: 50,
      roleCounts: possible
        ? { decl: 0, type: 0, ref: 0, call: 51 }
        : { decl: 0, type: 0, ref: 1, call: 0 },
    };
  });

  await h.waitFor(() => h.container.querySelectorAll("pre").length === 2);

  assert.match(h.tab.textContent ?? "", /ссылок на значение 1/);
  assert.match(h.tab.textContent ?? "", /возможных 51/);
  assert.doesNotMatch(h.tab.textContent ?? "", /вызовов/);

  const group = h.container.querySelector("section[aria-labelledby]");
  assert.ok(group);

  assert.equal(
    group.querySelector("h2")?.textContent,
    "Возможные использования 51",
  );

  assert.equal(group.querySelector("h3")?.textContent, "run() · вызов");
  assert.equal(group.querySelector("mark.opened")?.textContent, "run");
  assert.match(group.textContent ?? "", /Возможные цели · Session, Other/);
  assert.doesNotMatch(group.textContent ?? "", /список неполный/);

  const next = [...group.querySelectorAll("button")].find(
    (item) => item.textContent === "дальше",
  );

  assert.ok(next);
  await h.React.act(async () => next.click());

  await h.waitFor(
    () => group.textContent?.includes("список неполный") === true,
  );

  assert.equal(
    h.container.querySelector("mark.opened")?.textContent,
    "Session",
  );

  assert.deepEqual(requests, ["exact-0", "possible-0", "possible-1"]);
  assert.equal(h.scroll.mock.callCount(), 0);
});

it("shows a slice error if uses of a result exceed the corresponding role count", async (t) => {
  const h = await renderPlaces(t, () => ({
    items: places([{ role: "call", resultUsage: true }]),
    total: 1,
    possibleTotal: 0,
    page: 0,
    pageSize: 50,
    roleCounts: { decl: 0, type: 0, ref: 0, call: 1 },
    resultCounts: { decl: 0, type: 0, ref: 0, call: 2 },
  }));

  await h.waitFor(
    () => h.container.textContent?.includes("срез не разобран") === true,
  );

  assert.doesNotMatch(h.tab.textContent ?? "", /использований результата/);
});
