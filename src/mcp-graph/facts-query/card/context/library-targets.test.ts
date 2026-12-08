/** Точная библиотечная цель context и паритет карт с SQL. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../../cli/parse-call";
import { collectDelivery } from "../../../context-delivery-fixture.ts";
import { setCardLimits } from "../shared/limits.ts";
import { contextCard } from "./index.ts";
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
        const expected = contextCard(maps, { ...args, direction: "incoming" });

        assert.equal(
          contextCard(sql, { ...args, direction: "incoming" }),
          expected,
        );

        assert.match(expected, /incoming 2 files=1/);
        assert.match(expected, /fanIn=2 fanOut=0 testCall=0/);
        assert.doesNotMatch(expected, /other-parser|index: number/);
        const header = expected.split("\n").slice(0, 3).join("\n");
        assert.ok(header.includes(`source tree-sitter · ${NAME}`), header);
        const signature = LIBRARIES[0].signature;
        assert.ok(signature);
        assert.ok(header.includes(signature), header);

        if (args.line != null)
          assert.match(expected, /^context childForFieldName a\.js:3:/);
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
    const ambiguous = contextCard(maps, { ...args, direction: "incoming" });

    assert.equal(
      contextCard(sql, { ...args, direction: "incoming" }),
      ambiguous,
    );

    assert.doesNotMatch(ambiguous, /^incoming \d/m);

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
      const text = contextCard(maps, { ...selected, direction: "incoming" });

      assert.equal(
        contextCard(sql, { ...selected, direction: "incoming" }),
        text,
      );

      assert.match(
        text,
        line === 3 ? /incoming 2 files=1/ : /incoming 1 files=1/,
      );

      assert.ok(text.startsWith(`context ${NAME} a.js:${line}:`), text);
    }
  });
});

it("ограничивает входящие связи библиотечной цели выбранным файлом и явно открывает другие области", async () => {
  const other = `spec.childForFieldName("first"); spec.childForFieldName("second");
void spec.childForFieldName;
other.childForFieldName(); numeric.childForFieldName(1);
`;

  await withLibrarySources(
    { "a.js": SOURCE, "b.js": other },
    async (maps, sql) => {
      const args = {
        file: "a.js",
        symbol: NAME,
        line: 3,
        direction: "incoming",
      };

      const run = (source: typeof maps | typeof sql, query = args) =>
        collectDelivery(
          source,
          "context",
          { queries: [query] },
        );

      const local = await run(maps);

      assert.equal(await run(sql), local);
      assert.match(local, /incoming 2 files=1/);
      assert.match(local, /fanIn=2 fanOut=0 testCall=0/);
      assert.doesNotMatch(local, /b\.js|^read \d/m);
      const allArgs = { ...args, more: "all" };
      const hint = local.match(/^open (context\(.+\))$/m);
      assert.ok(hint, local);
      const token = hint[1];
      assert.ok(token);
      const call = parseMcpCall(token);
      assert.ok(!("error" in call));
      assert.equal(call.tool, "context");
      assert.deepEqual(call.args, { queries: [allArgs] });
      const expected = await run(maps, allArgs);

      assert.equal(await run(sql, allArgs), expected);
      assert.match(expected, /incoming 5 files=2/);
      assert.match(expected, /fanIn=4 fanOut=0 testCall=0/);
      assert.match(expected, /2:\d+ read childForFieldName\b/);
      assert.doesNotMatch(expected, /other-parser|index: number/);

      const firstLine = other.split("\n")[0];
      assert.ok(firstLine);

      for (const match of firstLine.matchAll(/childForFieldName/g)) {
        assert.ok(match.index != null);
        assert.ok(expected.includes(`1:${match.index + 1}`), expected);
      }

      assert.match(expected, /^  2:11 read childForFieldName\b/m);

      const fileArgs = { ...args, more: "b.js" };
      const selected = await run(maps, fileArgs);

      assert.equal(await run(sql, fileArgs), selected);
      assert.match(selected, /incoming 3 files=1/);
      assert.match(selected, /fanIn=2 fanOut=0 testCall=0/);
      assert.match(selected, /^ b\.js$/m);

      for (const match of firstLine.matchAll(/childForFieldName/g)) {
        assert.ok(match.index != null);
        assert.ok(selected.includes(`1:${match.index + 1}`), selected);
      }

      assert.match(selected, /^  2:11 read childForFieldName\b/m);
      assert.doesNotMatch(selected, /other-parser|index: number/);
      assert.equal(await run(maps), local);
      assert.equal(await run(sql), local);

      for (const source of [maps, sql]) {
        setCardLimits(source, { CONTEXT_INCOMING_LIST: 1 });

        const first = await run(source);

        assert.match(first, /^selection "a\.js" 0\+1\/2 partial/m);

        const page = first.match(/^page (.+)$/m);

        assert.ok(page?.[1], first);

        const next = parseMcpCall(page[1]);

        assert.ok(!("error" in next));
        assert.equal(next.tool, "context");
        assert.match(JSON.stringify(next.args), /"direction":"incoming"/);

        const rest = await collectDelivery(
          source,
          next.tool,
          next.args,
        );

        assert.match(rest, /^incoming 2 files=1$/m);
        assert.doesNotMatch(rest, /b\.js|^selection /m);
      }
    },
  );
});
