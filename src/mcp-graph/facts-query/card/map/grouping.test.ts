import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { setCardLimits } from "../shared/limits.ts";
import { decl, fact, project } from "../fixture.ts";

const SHARED_FILE = "src/area/long-shared-declaration-file.ts";
const OTHER_FILE = "src/area/long-other-declaration-file.ts";

function mapFixture() {
  const targets = [
    decl(
      SHARED_FILE,
      "alpha",
      10,
    ),
    decl(
      SHARED_FILE,
      "beta",
      20,
    ),
    decl(
      OTHER_FILE,
      "charlie",
      30,
    ),
    decl(
      SHARED_FILE,
      "delta",
      40,
    ),
  ];

  const calls = (file: string) =>
    targets.map((target, index) =>
      fact(
        file,
        "call",
        target.name,
        index + 1,
        {
          origin: {
            file: target.name === "charlie" ? OTHER_FILE : SHARED_FILE,
            symbol: target.symbol,
          },
        },
      ),
    );

  return project({
    [SHARED_FILE]: {
      facts: targets.filter((target) => target.name !== "charlie"),
      exports: ["alpha", "beta", "delta"],
    },
    [OTHER_FILE]: { facts: [targets[2]!], exports: ["charlie"] },
    "outside.ts": calls("outside.ts"),
    "src/area/use.ts": calls("src/area/use.ts"),
  });
}

it("map groups only adjacent declaration files while preserving selection order and metrics", async () => {
  const graph = mapFixture();

  const text = await runCardTool(
    graph,
    "map",
    { queries: [{ prefix: "src/area" }] },
  );

  assert.match(
    text,
    /doors 4 of 4\n  src\/area\/long-shared-declaration-file\.ts\n    10 alpha   fanIn 1\n    20 beta   fanIn 1\n  charlie   src\/area\/long-other-declaration-file\.ts:30   fanIn 1\n  delta   src\/area\/long-shared-declaration-file\.ts:40   fanIn 1/,
  );

  assert.match(
    text,
    /inside 4 of 4\n  src\/area\/long-shared-declaration-file\.ts\n    10 alpha   fanIn 1\n    20 beta   fanIn 1/,
  );

  assert.match(text, /selection "doors" · total 4 · start 0 · shown 4/);
  assert.match(text, /selection "inside" · total 4 · start 0 · shown 4/);
});

it("map keeps a declaration group local to its section page", async () => {
  const graph = mapFixture();

  setCardLimits(graph, { MAP_DOORS: 1 });

  const first = await runCardTool(
    graph,
    "map",
    { queries: [{ prefix: "src/area" }] },
  );

  const line = first.split("\n").find((entry) => entry.startsWith("page map("));

  assert.ok(line, first);

  const call = parseMcpCall(line.slice("page ".length));

  assert.ok(!("error" in call), line);

  const next = await runCardTool(
    graph,
    call.tool,
    call.args,
  );

  assert.match(first, /alpha   src\/area\/long-shared-declaration-file\.ts:10/);
  assert.match(next, /beta   src\/area\/long-shared-declaration-file\.ts:20/);
  assert.doesNotMatch(next, /alpha/);

  assert.match(
    next,
    /selection "doors" · total 4 · start 1 · shown 3 · remaining 0 · complete/,
  );

  assert.doesNotMatch(next, /^page map\(/m);
});

it("map retains flat rows when grouping would add text or tie after indentation", async () => {
  for (const file of ["a", "ab", "abc"]) {
    const alpha = decl(
      file,
      "alpha",
      1,
    );

    const beta = decl(
      file,
      "beta",
      2,
    );

    const graph = {
      ...project({
        [file]: { facts: [alpha, beta], exports: ["alpha", "beta"] },
        outside: [alpha, beta].map((target, index) =>
          fact(
            "outside",
            "call",
            target.name,
            index + 1,
            { origin: { file, symbol: target.symbol } },
          ),
        ),
      }),
      ...(file !== "a" ? { repo: "web" } : {}),
    };

    const text = await runCardTool(
      graph,
      "map",
      { queries: [{ prefix: file }] },
    );

    const indent = file !== "a" ? "    " : "  ";

    assert.ok(
      text.includes(
        `doors 2 of 2\n${indent}alpha   ${file}:1   fanIn 1\n${indent}beta   ${file}:2   fanIn 1`,
      ),
      text,
    );
  }
});
