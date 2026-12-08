import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { indexFromMaps } from "../../../load.ts";
import { decl, fact, project } from "../fixture.ts";

it("groups repeated targets without merging distinct repositories or roles", async () => {
  const file = "entry.ts";
  const targetFile = "target.ts";

  const selected = decl(
    file,
    "selected",
    1,
  );

  const target = decl(
    targetFile,
    "run",
    1,
  );

  const origin = { file: targetFile, symbol: target.symbol };

  const host = project({
    [file]: [
      selected,
      ...[2, 4].map((line) =>
        fact(
          file,
          "call",
          "alias",
          line,
          {
            parent: selected.symbol,
            origin: { ...origin, repo: "app" },
          },
        ),
      ),
      fact(
        file,
        "call",
        "alias",
        3,
        {
          parent: selected.symbol,
          origin: { ...origin, repo: "dep" },
          likely: "imported",
        },
      ),
      fact(
        file,
        "type",
        "alias",
        5,
        {
          parent: selected.symbol,
          origin: { ...origin, repo: "app" },
        },
      ),
      fact(
        file,
        "call",
        "run",
        6,
        { parent: selected.symbol },
      ),
    ],
    [targetFile]: [target],
  });

  const other = project({ [targetFile]: [target] });

  const graph = indexFromMaps(
    [
      { ...host, repo: "app" },
      { ...other, repo: "dep" },
    ],
    {
      root: "/fixture",
    },
  );

  const text = await runCardTool(
    graph,
    "context",
    {
      queries: [
        { file, symbol: "selected", repo: "app", direction: "outgoing" },
      ],
    },
  );

  assert.match(text, /^outgoing 4$/m);
  assert.match(text, /^    2 4 call alias · → run target\.ts:1$/m);

  assert.match(
    text,
    /^    3 call alias · → run target\.ts:1 repo dep · likely imported$/m,
  );

  assert.match(text, /^    6 call run · unresolved$/m);

  const combined = await runCardTool(
    graph,
    "context",
    {
      queries: [{ file, symbol: "selected", repo: "app" }],
    },
  );

  assert.doesNotMatch(combined, /type alias/);

  assert.equal(
    combined.slice(combined.indexOf("\noutgoing ")),
    text.slice(text.indexOf("\noutgoing ")),
  );
});
