/** Точная библиотечная цель callers и паритет карт с SQL. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../../cli/parse-call";
import { callersCard } from "./index";
import {
  LIBRARIES,
  NAME,
  SOURCE,
  withLibrarySources,
} from "./library-targets-fixture";

it("выбирает второе использование и находит обе ссылки одной библиотечной цели", async () => {
  await withLibrarySources(
    {
      "a.js": SOURCE,
      "other.js": "other.childForFieldName(); numeric.childForFieldName(1);\n",
    },
    (maps, sql) => {
      for (const args of [
        { file: "a.js", symbol: NAME, line: 3 },
        { file: "a.js", symbol: NAME },
      ]) {
        const expected = callersCard(maps, args);
        assert.equal(callersCard(sql, args), expected);
        assert.match(expected, /callers 2 · 1 files/);
        assert.match(expected, /fanIn 2 · fanOut 0 · testCall 0/);
        assert.doesNotMatch(expected, /other-parser|index: number/);
        const header = expected.split("\n").slice(0, 3).join("\n");
        assert.ok(header.includes(`source tree-sitter · ${NAME}`), header);
        const signature = LIBRARIES[0].signature;
        assert.ok(signature);
        assert.ok(header.includes(signature), header);

        if (args.line != null)
          assert.match(expected, /^childForFieldName  a\.js:3:/);
      }
    },
  );
});

it("просит уточнить место при нескольких pkg или сигнатурах одного имени", async () => {
  const source = SOURCE.replace(
    "}\n",
    "  other.childForFieldName();\n  numeric.childForFieldName(1);\n}\n",
  );

  await withLibrarySources({ "a.js": source }, (maps, sql) => {
    const args = { file: "a.js", symbol: NAME };
    const ambiguous = callersCard(maps, args);
    assert.equal(callersCard(sql, args), ambiguous);
    assert.doesNotMatch(ambiguous, /^callers \d/m);

    assert.match(ambiguous, /^\s+a\.js$/m);

    for (const [line, card] of [
      [2, LIBRARIES[0]],
      [4, LIBRARIES[1]],
      [5, LIBRARIES[2]],
    ] as const) {
      const choice = ambiguous
        .split("\n")
        .find((row) => new RegExp(`^\\s+${line} ${NAME} `).test(row));

      assert.ok(choice, ambiguous);
      assert.ok(choice.includes(card.pkg), choice);
      assert.ok(choice.includes(card.signature ?? ""), choice);
    }

    for (const line of [3, 4, 5]) {
      const selected = { ...args, line };
      const text = callersCard(maps, selected);
      assert.equal(callersCard(sql, selected), text);

      assert.match(
        text,
        line === 3 ? /callers 2 · 1 files/ : /callers 1 · 1 files/,
      );

      assert.ok(text.startsWith(`${NAME}  a.js:${line}:`), text);
    }
  });
});

it("ограничивает библиотечные callers выбранным файлом и явно открывает другие области", async () => {
  const other = `spec.childForFieldName("first"); spec.childForFieldName("second");
void spec.childForFieldName;
other.childForFieldName(); numeric.childForFieldName(1);
`;

  await withLibrarySources({ "a.js": SOURCE, "b.js": other }, (maps, sql) => {
    const args = { file: "a.js", symbol: NAME, line: 3 };
    const local = callersCard(maps, args);
    assert.equal(callersCard(sql, args), local);
    assert.match(local, /callers 2 · 1 files/);
    assert.match(local, /fanIn 2 · fanOut 0 · testCall 0/);
    assert.doesNotMatch(local, /b\.js|^read \d/m);
    const allArgs = { ...args, more: "all" };
    const hint = local.match(/^open (callers\(.+\))$/m);
    assert.ok(hint, local);
    const token = hint[1];
    assert.ok(token);
    const call = parseMcpCall(token);
    assert.ok(!("error" in call));
    assert.equal(call.tool, "callers");
    assert.deepEqual(call.args, { queries: [allArgs] });
    const expected = callersCard(maps, allArgs);
    assert.equal(callersCard(sql, allArgs), expected);
    assert.match(expected, /callers 5 · 2 files/);
    assert.match(expected, /fanIn 4 · fanOut 0 · testCall 0/);
    assert.match(expected, /read 1/);
    assert.doesNotMatch(expected, /other-parser|index: number/);

    const firstLine = other.split("\n")[0];
    assert.ok(firstLine);

    for (const match of firstLine.matchAll(/childForFieldName/g)) {
      assert.ok(match.index != null);
      assert.ok(expected.includes(`1:${match.index + 1}`), expected);
    }

    assert.ok(expected.includes("b.js:2:11 read"), expected);

    const fileArgs = { ...args, more: "b.js" };
    const selected = callersCard(maps, fileArgs);
    assert.equal(callersCard(sql, fileArgs), selected);
    assert.match(selected, /callers 3 · 1 files/);
    assert.match(selected, /fanIn 2 · fanOut 0 · testCall 0/);
    assert.match(selected, /read 1/);

    for (const match of firstLine.matchAll(/childForFieldName/g)) {
      assert.ok(match.index != null);
      assert.ok(selected.includes(`1:${match.index + 1}`), selected);
    }

    assert.ok(selected.includes("b.js:2:11 read"), selected);
    assert.doesNotMatch(selected, /other-parser|index: number/);
    assert.equal(callersCard(maps, args), local);
    assert.equal(callersCard(sql, args), local);
  });
});
