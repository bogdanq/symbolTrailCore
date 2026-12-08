import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { setCardLimits } from "../shared/limits.ts";
import {
  assertCardVariants,
  assertUniqueRepositories,
  read,
} from "./integration-assertions.ts";
import {
  cases,
  emptyCases,
  scopedCases,
  type CardCase,
} from "./integration-cases.ts";
import { withIntegrationFixture } from "./integration-fixture.ts";

for (const extension of ["js", "ts"] as const) {
  for (const count of [1, 3]) {
    it(`groups indexed Git repositories once across cards, scopes and pages (${extension}, ${count} repos)`, (t) =>
      withIntegrationFixture(
        extension,
        count,
        async ({ maps, sql, names }) => {
          const cards = cases(extension).map((card) => ({
            ...card,
            query: Object.fromEntries(
              Object.entries(card.query).filter(
                ([key]) => count > 1 || key !== "repo",
              ),
            ),
          }));

          for (const graph of [maps, sql]) {
            setCardLimits(graph, {
              CONTEXT_LIST: 1,
              DEAD_LIST: 1,
              FIND_NAME: 1,
              MAP_DOORS: 1,
              MAP_NEIGHBORS: 1,
              MAP_INSIDE: 1,
              MAP_HOTSPOT: 1,
            });
          }

          for (const [index, card] of cards.entries()) {
            await t.test(`${card.tool} case ${index}`, async () => {
              await assertCardVariants(
                maps,
                sql,
                names,
                card,
              );
            });
          }

          const context = await read(
            maps,
            cards[0]!,
            "all",
          );

          assert.equal(
            (
              context.match(
                new RegExp(
                  `^\\s*\\[SOURCE\\] src/target\\.${extension}$`,
                  "gm",
                ),
              ) ?? []
            ).length,
            1,
            context,
          );

          assert.match(context, /\bexport function target\(value = 0\)/);

          assert.match(
            context,
            new RegExp(`^incoming ${7 * count} files=\\d+$`, "m"),
          );

          assert.equal(
            (
              context.match(
                /^ +test 1 call\n +src\/host\.test\.[jt]s\n +1:\d+ import target[^\n]*\n +2:\d+ call target\b/gm,
              ) ?? []
            ).length,
            count,
            context,
          );

          assert.equal(
            (context.match(/^ +4:\d+ 5:\d+ call target\b/gm) ?? []).length,
            count,
            context,
          );

          for (const [card, declaration] of [
            [
              cards.find((card) => card.tool === "find" && card.query.raw)!,
              "host",
            ],
            [cards.find((card) => card.tool === "dead")!, "unused"],
          ] as const) {
            const text = await read(
              maps,
              card,
              "all",
            );

            const declarationName = new RegExp(
              card.tool === "dead"
                ? `\\b${declaration} (?:unused-export|no-usages)\\b`
                : `\\b${declaration}\\b`,
            );

            assert.equal(
              text.split("\n").filter((line) => declarationName.test(line))
                .length,
              card.tool === "dead" ? count * 2 : count,
              text,
            );
          }

          for (const repo of names.slice(1))
            assert.match(
              context,
              new RegExp(`^ repo ${repo}\\n  src/host\\.[jt]s$`, "m"),
            );

          for (const card of scopedCases(extension)) {
            const scoped: CardCase = {
              ...card,
              query:
                count > 1
                  ? card.query
                  : Object.fromEntries(
                      Object.entries(card.query).filter(
                        ([key]) => key !== "repo",
                      ),
                    ),
            };

            const text = await read(
              maps,
              scoped,
              "all",
            );

            assert.match(text, card.content);
            assertUniqueRepositories(text, names);

            for (const repo of card.tool === "map" ? [] : names.slice(1)) {
              assert.doesNotMatch(
                text,
                new RegExp(`^repo ${repo}$|\\brepo ${repo}\\b`, "m"),
              );
            }
          }

          await t.test(
            "empty selections preserve reasons in maps and SQLite",
            async () => {
              const empty = emptyCases(extension);

              for (const card of empty) {
                if (count === 1) delete card.query.repo;

                const text = await read(maps, card);

                assert.match(text, card.content);
                assertUniqueRepositories(text, names);
                assert.doesNotMatch(text, /^page /m);
                assert.equal(await read(sql, card), text);
              }
            },
          );

          const cycles = await runCardTool(
            maps,
            "cycles",
            { queries: [{}] },
          );

          assert.match(cycles, new RegExp(`^cycles ${count * 2}$`, "m"));
          assertUniqueRepositories(cycles, names);

          for (const repo of count > 1 ? names : []) {
            assert.match(cycles, new RegExp(`^repo ${repo}$`, "m"));
          }
        },
      ));
  }
}
