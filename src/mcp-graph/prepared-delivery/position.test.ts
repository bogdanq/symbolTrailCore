import assert from "node:assert/strict";
import { it } from "node:test";
import {
  deliveryContent,
  deliverFragment,
  type DeliveryContent,
} from "../facts-query/card/shared/delivery/content.ts";

function checkPosition(
  content: DeliveryContent,
  start: number,
  position: string,
): void {
  const shown = content.text.length - start;

  assert.equal(
    deliverFragment(
      content,
      start,
      16_000,
      (offset) => `page ${offset}`,
    ),
    `delivery · total ${content.text.length} · start ${start} · shown ${shown} · remaining 0 · complete · ${position}\n${content.text.slice(start)}`,
  );
}

it("preserves source and UTF-16 positions for replayed offsets in arbitrary order", () => {
  const text = [
    "heading",
    "source a.js:1-2",
    "  1  alpha🙂();",
    "note",
    "  2  beta();",
    " source b.js:7-7",
    "\t7  gamma();",
    "source unfinished",
  ].join("\n");

  const content = deliveryContent(text, new Set());

  const cases: [number, string][] = [
    [text.indexOf("gamma") + 2, "line 7 · column 6 · source b.js:7-7"],
    [text.indexOf("alpha") + 6, "line 3 · column 11 · source a.js:1-2"],
    [text.indexOf("note") + 2, "line 4 · column 2"],
    [0, "line 1 · column 0"],
    [text.indexOf("beta"), "line 5 · column 5 · source a.js:1-2"],
    [text.indexOf("\n"), "line 1 · column 7"],
    [text.indexOf("source a"), "line 2 · column 0"],
    [text.length, "line 8 · column 17"],
  ];

  for (const [start, position] of cases) {
    checkPosition(
      content,
      start,
      position,
    );
  }
});

it("preserves empty, trailing-newline and CRLF position metadata", () => {
  checkPosition(
    deliveryContent("", new Set()),
    0,
    "line 1 · column 0",
  );

  checkPosition(
    deliveryContent("x\n", new Set()),
    2,
    "line 2 · column 0",
  );

  const text = "source a.js:1-1\r\n\t1  foo();\r\n";

  checkPosition(
    deliveryContent(text, new Set()),
    text.indexOf("foo"),
    "line 2 · column 4 · source a.js:1-1\r",
  );
});

it("restores file and range pointers inside grouped source and repository sections", () => {
  const text = [
    "source a.js",
    "  1-3",
    "    1  first();",
    "  8-10",
    "    8  second();",
    "repo right",
    "  source a.js",
    "    2-4",
    "      2  third();",
  ].join("\n");

  const content = deliveryContent(text, new Set());

  const cases: [string, string][] = [
    ["first", "line 3 · column 7 · source a.js:1-3"],
    ["second", "line 5 · column 7 · source a.js:8-10"],
    ["third", "line 9 · column 9 · source a.js:2-4"],
  ];

  for (const [needle, position] of cases) {
    checkPosition(
      content,
      text.indexOf(needle),
      position,
    );
  }
});

it("delivers a leading newline when it fits an otherwise exhausted budget", () => {
  const content = deliveryContent("\n" + "a".repeat(1000), new Set());

  for (const budget of [97, 98, 99]) {
    const reply = deliverFragment(
      content,
      0,
      budget,
      (offset) => `page:${offset}`,
    );

    assert.equal(
      reply,
      "delivery · total 1001 · start 0 · shown 1 · remaining 1000 · partial · line 1 · column 0\n\n\npage:1",
    );

    assert.ok(reply.length <= budget);
  }
});

it("stops when a newline boundary cannot shrink enough to fit the budget", () => {
  const content = deliveryContent("\n" + "a".repeat(1000), new Set());

  for (const budget of [0, 50, 96]) {
    let commands = 0;

    const reply = deliverFragment(
      content,
      0,
      budget,
      (offset) => {
        // Повтор прежней границы должен завершиться ошибкой, а не вечным циклом.
        assert.ok(++commands < 10, "delivery must make progress");

        return `page:${offset}`;
      },
    );

    assert.equal(
      reply,
      "response-too-large: continuation and delivery metadata exceed the response budget; selection is not complete",
    );
  }
});

it("keeps hundreds of reordered address commands atomic across fragments", () => {
  const commands = Array.from(
    { length: 500 },
    (_, index) => `page tool({ marker: '${index}:${"x".repeat(100)}' })`,
  );

  const lines = commands.flatMap((command, index) => [
    `body ${index}`,
    command,
  ]);

  const content = deliveryContent(
    lines.join("\n"),
    new Set(commands.map((_, index) => index * 2 + 1)),
  );

  const fragments: string[] = [];
  let start = 0;

  while (start < content.text.length) {
    const reply = deliverFragment(
      content,
      start,
      1000,
      (offset) => `page ${offset}`,
    );

    const header = reply.match(/^delivery .*? · shown (\d+)[^\n]*\n/);

    assert.ok(header);
    assert.ok(reply.length <= 1000);

    const shown = Number(header[1]);

    assert.ok(shown > 0);
    fragments.push(reply.slice(header[0].length, header[0].length + shown));
    start += shown;
  }

  assert.equal(fragments.join(""), content.text);

  for (const command of commands) {
    assert.ok(fragments.some((fragment) => fragment.includes(command)));
  }
});
