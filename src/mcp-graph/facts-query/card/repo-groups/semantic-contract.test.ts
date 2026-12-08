import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { runCardTool } from "../../../dispatch.ts";
import type { LoadedIndex } from "../../../types.ts";
import { withIntegrationFixture } from "./integration-fixture.ts";

function productionTargets(index: LoadedIndex, extension: string) {
  const counts = new Map<string, number>();

  for (const graph of index.graphs) {
    for (const [file, entry] of Object.entries(graph.factsMap)) {
      if (graph.fileMap[file]?.tag === "test") continue;

      for (const fact of entry.facts) {
        if (
          fact.role !== "call" ||
          fact.name !== "target" ||
          fact.origin?.file !== `src/target.${extension}`
        )
          continue;

        const repo = fact.origin.repo ?? graph.repo;

        assert.ok(repo);
        counts.set(repo, (counts.get(repo) ?? 0) + 1);
      }
    }
  }

  return [...counts].map(([repo, count]) => `${repo}:${count}`).sort();
}

function incomingNeighbors(index: LoadedIndex) {
  const counts = new Map<string, number>();

  for (const graph of index.graphs) {
    if (graph.repo === "alpha") continue;

    for (const node of Object.values(graph.fileMap)) {
      for (const edge of node.out) {
        if (edge.repo !== "alpha" || !edge.to.startsWith("src/")) continue;

        assert.ok(graph.repo);
        counts.set(graph.repo, (counts.get(graph.repo) ?? 0) + 1);
      }
    }
  }

  return [...counts].map(([repo, count]) => `${repo}:${count}`).sort();
}

function renderedRows(text: string, pattern: RegExp) {
  let repo = text.split("\n")[0]?.match(/ repo (\S+)$/)?.[1] ?? "";
  const rows: string[] = [];

  for (const line of text.split("\n")) {
    if (/^repo (alpha|beta|gamma)$/.test(line)) repo = line.slice(5);

    const match = pattern.exec(line.trim());

    if (match) rows.push(`${repo}:${match[1]}`);
  }

  return rows.sort();
}

for (const extension of ["js", "ts"] as const) {
  it(`map inside keeps foreign calls off unused local declarations (${extension})`, () =>
    withIntegrationFixture(
      extension,
      3,
      async ({ maps, sql }) => {
        assert.deepEqual(productionTargets(maps, extension), ["alpha:6"]);

        const cards = await Promise.all(
          [maps, sql].map((graph) =>
            runCardTool(
              graph,
              "map",
              { queries: [{ prefix: "src", more: "all" }] },
            ),
          ),
        );

        const targets = cards.map((card) =>
          renderedRows(card, /^target\s+src\/target\.[jt]s:1\s+fanIn=(\d+)$/),
        );

        assert.deepEqual(targets, [["alpha:6"], ["alpha:6"]]);
      },
    ));

  it(`map doors aggregates foreign calls at their actual declaration (${extension})`, () =>
    withIntegrationFixture(
      extension,
      3,
      async ({ maps, sql }) => {
        const expected = productionTargets(maps, extension);

        assert.deepEqual(expected, ["alpha:6"]);

        const cards = await Promise.all(
          [maps, sql].map((graph) =>
            runCardTool(
              graph,
              "map",
              {
                queries: [{ prefix: `src/target.${extension}`, more: "all" }],
              },
            ),
          ),
        );

        const targets = cards.map((card) =>
          renderedRows(card, /^target\s+src\/target\.[jt]s:1\s+fanIn=(\d+)$/),
        );

        assert.deepEqual(targets, [expected, expected]);

        for (const [index, card] of cards.entries()) {
          const transition = card
            .split("\n")
            .find((line) => line.startsWith("open "));

          assert.ok(transition, card);

          const next = parseMcpCall(transition.slice(5));

          assert.ok(!("error" in next), transition);
          assert.equal(next.tool, "context");

          assert.deepEqual(next.args, {
            queries: [
              {
                file: `src/target.${extension}`,
                symbol: "target",
                repo: "alpha",
                direction: "incoming",
              },
            ],
          });

          const consumers = await runCardTool(
            [maps, sql][index]!,
            next.tool,
            next.args,
          );

          assert.match(
            consumers,
            /^context target src\/target\.[jt]s:1:17 repo alpha$/m,
          );

          for (const repo of ["beta", "gamma"]) {
            const lines = consumers.split("\n");
            const heading = lines.indexOf(" repo " + repo);

            assert.notEqual(
              heading,
              -1,
              consumers,
            );

            assert.match(lines[heading + 1]!, /^  src\/host\.[jt]s$/);
            const block = lines.slice(heading + 1, heading + 8).join("\n");

            assert.match(block, /^    4:\d+ 5:\d+ call target\b/m);
          }
        }
      },
    ));

  it(`map scopes target declarations without losing foreign calls (${extension})`, () =>
    withIntegrationFixture(
      extension,
      3,
      async ({ maps, sql }) => {
        for (const graph of [maps, sql]) {
          const file = `src/target.${extension}`;

          const alpha = await runCardTool(
            graph,
            "map",
            { queries: [{ prefix: file, repo: "alpha", more: "all" }] },
          );

          assert.deepEqual(
            renderedRows(
              alpha,
              /^target\s+src\/target\.[jt]s:1\s+fanIn=(\d+)$/,
            ),
            ["alpha:6"],
          );

          const area = await runCardTool(
            graph,
            "map",
            { queries: [{ prefix: "src", repo: "alpha", more: "all" }] },
          );

          assert.match(
            area,
            /doors 1 of 1\n\s+target\s+src\/target\.[jt]s:1\s+fanIn=4/,
          );

          assert.match(
            area,
            /inside 2 of 2\n\s+target\s+src\/target\.[jt]s:1\s+fanIn=2/,
          );

          const beta = await runCardTool(
            graph,
            "map",
            { queries: [{ prefix: file, repo: "beta", more: "all" }] },
          );

          assert.doesNotMatch(beta, /\btarget\s+src\/target\.[jt]s:1/);
          assert.doesNotMatch(beta, /^open context\(/m);
        }
      },
    ));

  it(`map neighbors includes incoming tests from foreign repositories (${extension})`, () =>
    withIntegrationFixture(
      extension,
      3,
      async ({ maps, sql }) => {
        const expected = incomingNeighbors(maps);

        assert.deepEqual(expected, ["beta:3", "gamma:3"]);

        const cards = await Promise.all(
          [maps, sql].map((graph) =>
            runCardTool(
              graph,
              "map",
              { queries: [{ prefix: "src", repo: "alpha", more: "all" }] },
            ),
          ),
        );

        const neighbors = cards.map((card) =>
          renderedRows(card, /^← src\s+(\d+)$/),
        );

        assert.deepEqual(neighbors, [expected, expected]);
      },
    ));

  it(`outgoing context keeps the repositories of the call and its target (${extension})`, () =>
    withIntegrationFixture(
      extension,
      3,
      async ({ maps, sql }) => {
        const caller = maps.graphs.find((graph) => graph.repo === "beta");

        assert.ok(caller);

        const calls = caller.factsMap[`src/host.${extension}`]!.facts.filter(
          (fact) => fact.role === "call" && fact.name === "target",
        );

        assert.deepEqual(
          calls.map((fact) => fact.origin?.repo),
          ["alpha", "alpha"],
        );

        const cards = await Promise.all(
          [maps, sql].map((graph) =>
            runCardTool(
              graph,
              "context",
              {
                queries: [
                  {
                    repo: "beta",
                    file: `src/host.${extension}`,
                    symbol: "host",
                    direction: "outgoing",
                  },
                ],
              },
            ),
          ),
        );

        for (const card of cards) {
          assert.match(
            card,
            /^context host src\/host\.[jt]s:3:17-7 repo beta$/m,
          );

          assert.match(card, /^ repo beta\n  src\/host\.[jt]s$/m);

          assert.match(
            card,
            /^    4:\d+ 5:\d+ call target.*→ target src\/target\.[jt]s:1:\d+ repo alpha/m,
          );
        }
      },
    ));
}
