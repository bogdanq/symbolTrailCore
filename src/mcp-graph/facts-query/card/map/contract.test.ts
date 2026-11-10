import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { collectDelivery } from "../../../context-delivery-fixture.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import { ageCardCache } from "../../model-cache.ts";
import { chunk } from "../../fixtures.ts";
import { decl, fact, project } from "../fixture.ts";
import { mapGraph } from "../repo-groups/fixture.ts";
import { setCardLimits } from "../shared/limits.ts";
import {
  openIndex,
  writeRepo,
  readFileSkeleton,
} from "../../../../sqlite/store.ts";

function pages(text: string) {
  return text
    .split("\n")
    .filter((line) => line.trimStart().startsWith("page "))
    .map((line) => {
      const parsed = parseMcpCall(line.trim().slice(5));
      assert.ok(!("error" in parsed), line);

      return parsed;
    });
}

function rows(text: string) {
  let repo = text.split("\n")[0]?.match(/  repo (\S+)$/)?.[1] ?? "";
  let section = "";
  const result: string[] = [];

  for (const line of text.split("\n")) {
    if (/^\S+$/.test(line)) repo = line;

    const header = line
      .trim()
      .match(/^(doors|neighbors|inside|hotspot) \d+ of \d+$/);

    if (header) section = header[1]!;

    if (/fanIn \d+$|^\s*← |^\s*→ |\d+ sha$/.test(line))
      result.push(`${repo}\0${section}\0${line.trim()}`);
  }

  return result;
}

function insideGraph(count: number) {
  const file = "src/area/entry.js";

  const facts = Array.from({ length: count }, (_, index) => {
    const name = `target${String(index).padStart(4, "0")}${"x".repeat(70)}`;

    const target = decl(
      file,
      name,
      index + 1,
    );

    return [
      target,
      fact(
        file,
        "call",
        name,
        count + index + 1,
        { origin: { file, symbol: target.symbol } },
      ),
    ];
  }).flat();

  return project({ [file]: facts });
}

it("keeps all four map sections independent and delivers every row once", async () => {
  const graph = indexFromMaps(["A", "B", "C", "D", "E"].map(mapGraph), {
    root: "/fixture",
    version: "map-contract",
  });

  setCardLimits(graph, {
    MAP_DOORS: 2,
    MAP_NEIGHBORS: 2,
    MAP_INSIDE: 2,
    MAP_HOTSPOT: 2,
  });

  const first = await runCardTool(
    graph,
    "map",
    { queries: [{ prefix: "src/area" }] },
  );

  const tails = pages(first);
  assert.equal(tails.length, 4);

  for (const [index, name] of [
    "doors",
    "neighbors",
    "inside",
    "hotspot",
  ].entries()) {
    const tail = tails[index]!;

    const rest = await runCardTool(
      graph,
      tail.tool,
      tail.args,
    );

    assert.match(
      rest,
      new RegExp(
        `selection "${name}".*start 2.*shown 3.*remaining 0.*complete`,
      ),
    );

    assert.doesNotMatch(rest, /open callers|selection ·/);

    for (const other of ["doors", "neighbors", "inside", "hotspot"].filter(
      (value) => value !== name,
    )) {
      assert.doesNotMatch(
        rest,
        new RegExp(`^(?:selection "${other}"|\\s*${other} \\d+)`, "m"),
      );
    }

    assert.equal(pages(rest).length, 0);

    assert.equal(
      await runCardTool(
        graph,
        tail.tool,
        tail.args,
      ),
      rest,
    );
  }

  const full = await runCardTool(
    graph,
    "map",
    { queries: [{ prefix: "src/area", more: "all" }] },
  );

  const received = rows(first);

  for (const tail of tails) {
    let call = tail;

    for (;;) {
      const reply = await runCardTool(
        graph,
        call.tool,
        call.args,
      );

      received.push(...rows(reply));
      const next = pages(reply)[0];

      if (!next) break;

      call = next;
    }
  }

  assert.deepEqual(received.sort(), rows(full).sort());
  assert.equal(new Set(received).size, 20);
});

it("pins the q-selected map area after cache expiry and omits initial search banners", async () => {
  const phrase = "authentication service";

  const base = project({
    "src/area/a.js": [
      decl(
        "src/area/a.js",
        "a",
        1,
      ),
    ],
    "src/area/b.js": [
      decl(
        "src/area/b.js",
        "b",
        1,
      ),
    ],
    "src/other/c.js": [
      decl(
        "src/other/c.js",
        "c",
        1,
      ),
    ],
    "consumer.js": [
      fact(
        "consumer.js",
        "call",
        "a",
        1,
        {
          origin: {
            file: "src/area/a.js",
            symbol: "src/area/a.js///a/function",
          },
        },
      ),
      fact(
        "consumer.js",
        "call",
        "b",
        2,
        {
          origin: {
            file: "src/area/b.js",
            symbol: "src/area/b.js///b/function",
          },
        },
      ),
    ],
  });

  base.meta.version = "map-contract";

  base.chunkMap = {
    chunks: await Promise.all(
      ["src/area/a.js", "src/area/b.js", "src/other/c.js"].map((file) =>
        chunk(
          file,
          phrase,
          { symbol: base.factsMap[file]!.facts[0]!.symbol },
        ),
      ),
    ),
  };

  setCardLimits(base, { MAP_DOORS: 1 });

  const first = await runCardTool(
    base,
    "map",
    { queries: [{ q: phrase }] },
  );

  assert.match(first, /^map src\/area  from /);
  assert.match(first, /^also src\/other/m);
  const tail = pages(first)[0]!;

  const rest = await runCardTool(
    base,
    tail.tool,
    tail.args,
  );

  assert.doesNotMatch(rest, /\bfrom |^also |open callers/m);

  ageCardCache(base, 0);
  base.chunkMap = { chunks: [] };

  assert.equal(
    await runCardTool(
      base,
      tail.tool,
      tail.args,
    ),
    rest,
  );

  const fresh = project({});
  fresh.fileMap = base.fileMap;
  fresh.factsMap = base.factsMap;
  fresh.meta = base.meta;
  setCardLimits(fresh, { MAP_DOORS: 1 });

  assert.equal(
    await runCardTool(
      fresh,
      tail.tool,
      tail.args,
    ),
    rest,
  );
});

it("keeps the repository selected inside q when another snapshot has the same area", async () => {
  const graphs = [mapGraph("A"), mapGraph("B")];
  const phrase = "authentication service";

  for (const graph of graphs) {
    graph.chunkMap = {
      chunks: [
        await chunk(
          "src/area/a.js",
          phrase,
          { symbol: "src/area/a.js///target/function" },
        ),
      ],
    };
  }

  const index = indexFromMaps(graphs, {
    root: "/fixture",
    version: "map-contract",
  });

  const text = await runCardTool(
    index,
    "map",
    { queries: [{ q: `${phrase} repo:A` }] },
  );

  assert.match(text, /repo A/);
  assert.doesNotMatch(text, /^B$/m);
  assert.equal(rows(text).length, 4);

  const explicit = await runCardTool(
    index,
    "map",
    { queries: [{ q: `${phrase} repo:A`, repo: "B" }] },
  );

  assert.match(explicit, /repo B/);
  assert.doesNotMatch(explicit, /^A$/m);
  assert.equal(rows(explicit).length, 4);
});

it("preserves all map limits at empty, exact and adjacent boundaries", async () => {
  for (const count of [0, 1, 9, 10, 11, 15, 16, 17, 19, 20, 21]) {
    const graph = indexFromMaps(
      Array.from({ length: count }, (_, index) => mapGraph(`r${index}`)),
      { root: "/fixture", version: "map-contract" },
    );

    const first = await runCardTool(
      graph,
      "map",
      { queries: [{ prefix: "src/area" }] },
    );

    const received = rows(first);

    for (const [name, cap] of [
      ["doors", 16],
      ["neighbors", 20],
      ["inside", 150],
      ["hotspot", 10],
    ] as const) {
      if (count)
        assert.match(
          first,
          new RegExp(
            `selection "${name}".*total ${count}.*shown ${Math.min(cap, count)}.*remaining ${Math.max(0, count - cap)}`,
          ),
        );
    }

    const pending = pages(first);

    while (pending.length) {
      const next = pending.shift()!;

      const reply = await runCardTool(
        graph,
        next.tool,
        next.args,
      );

      received.push(...rows(reply));
      pending.push(...pages(reply));
      assert.ok(received.length <= count * 4);
    }

    assert.equal(received.length, count * 4);
    assert.equal(new Set(received).size, count * 4);

    assert.deepEqual(
      received.sort(),
      rows(
        await runCardTool(
          graph,
          "map",
          { queries: [{ prefix: "src/area", more: "all" }] },
        ),
      ).sort(),
    );
  }
});

it("shows up to 150 inside rows at the default overview boundary", async () => {
  for (const count of [149, 150, 151]) {
    const graph = insideGraph(count);

    const first = await collectDelivery(
      graph,
      "map",
      { queries: [{ prefix: "src/area" }] },
    );

    assert.match(
      first,
      new RegExp(
        `selection "inside".*total ${count}.*start 0.*shown ${Math.min(150, count)}.*remaining ${Math.max(0, count - 150)}`,
      ),
    );

    assert.equal(rows(first).length, Math.min(150, count));
    assert.equal(pages(first).length, count > 150 ? 1 : 0);
  }
});

it("finishes an inside remainder larger than 150 through bounded content delivery without another selection page", async () => {
  const graph = insideGraph(401);

  const first = await collectDelivery(
    graph,
    "map",
    { queries: [{ prefix: "src/area" }] },
  );

  assert.match(
    first,
    /selection "inside".*total 401.*shown 150.*remaining 251/,
  );

  const [tail] = pages(first);

  assert.ok(tail);

  const partial = await runCardTool(
    graph,
    tail.tool,
    tail.args,
  );

  assert.ok(partial.length <= 16_000);
  assert.match(partial, /^delivery .*partial/m);

  const rest = await collectDelivery(
    graph,
    tail.tool,
    tail.args,
  );

  assert.match(
    rest,
    /selection "inside".*total 401.*start 150.*shown 251.*remaining 0.*complete/,
  );

  assert.equal(pages(rest).length, 0);

  const received = [...rows(first), ...rows(rest)];

  const full = await collectDelivery(
    graph,
    "map",
    { queries: [{ prefix: "src/area", more: "all" }] },
  );

  assert.equal(received.length, 401);
  assert.equal(new Set(received).size, 401);
  assert.deepEqual(received.sort(), rows(full).sort());

  const query = (tail.args.queries as Record<string, unknown>[])[0]!;

  const batch = await collectDelivery(
    graph,
    "map",
    { queries: [query, query] },
  );

  const blocks = batch.split(/^\[\d+\]\n/m).slice(1);

  assert.equal(blocks.length, 2);

  for (const block of blocks) assert.equal(block.trim(), rest.trim());
});

it("finishes each other section's remainder after its default overview cap", async () => {
  const graph = indexFromMaps(
    Array.from({ length: 61 }, (_, index) => mapGraph(`r${index}`)),
    { root: "/fixture", version: "map-contract" },
  );

  const first = await collectDelivery(
    graph,
    "map",
    { queries: [{ prefix: "src/area" }] },
  );

  const tails = pages(first);

  assert.equal(tails.length, 3);

  const received = rows(first);

  for (const [index, [name, cap]] of (
    [
      ["doors", 16],
      ["neighbors", 20],
      ["hotspot", 10],
    ] as const
  ).entries()) {
    const tail = tails[index]!;

    const rest = await collectDelivery(
      graph,
      tail.tool,
      tail.args,
    );

    assert.match(
      first,
      new RegExp(`selection "${name}".*total 61.*shown ${cap}`),
    );

    assert.match(
      rest,
      new RegExp(
        `selection "${name}".*total 61.*start ${cap}.*shown ${61 - cap}.*remaining 0.*complete`,
      ),
    );

    assert.equal(pages(rest).length, 0);
    received.push(...rows(rest));
  }

  const full = await collectDelivery(
    graph,
    "map",
    { queries: [{ prefix: "src/area", more: "all" }] },
  );

  assert.equal(received.length, 244);
  assert.equal(new Set(received).size, 244);
  assert.deepEqual(received.sort(), rows(full).sort());
});

it("keeps SQLite map pages equal to maps and rejects changed scopes and malformed offsets", async () => {
  const db = openIndex(":memory:");
  const graphs = ["A", "B", "C"].map(mapGraph);
  const meta = { root: "/fixture", version: "map-contract" };
  const memory = indexFromMaps(graphs, meta);
  setCardLimits(memory, { MAP_DOORS: 1 });

  try {
    const sqlGraphs = graphs.map((graph) => {
      writeRepo(
        db,
        graph.repo,
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          gitMap: graph.gitMap,
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root: graph.meta.root, at: "map-contract" },
      );

      const sql = graphFromMaps(
        readFileSkeleton(db, graph.repo),
        {},
        graph.meta,
        { repo: graph.repo },
      );

      sql.sql = { db, repo: graph.repo };

      return sql;
    });

    const sql = indexFromMaps(sqlGraphs, meta);
    sql.db = db;
    sql.dbPath = ":memory:";
    setCardLimits(sql, { MAP_DOORS: 1 });
    const args = { queries: [{ prefix: "src/area" }] };

    const first = await runCardTool(
      memory,
      "map",
      args,
    );

    assert.equal(
      await runCardTool(
        sql,
        "map",
        args,
      ),
      first,
    );

    const tail = pages(first)[0]!;

    const rest = await runCardTool(
      memory,
      tail.tool,
      tail.args,
    );

    assert.equal(
      await runCardTool(
        sql,
        tail.tool,
        tail.args,
      ),
      rest,
    );

    const selection = (tail.args.queries as Record<string, unknown>[])[0]!;

    for (const patch of [
      { prefix: "src/other" },
      { repo: "A" },
      { q: "another phrase" },
    ]) {
      assert.match(
        await runCardTool(
          memory,
          "map",
          { queries: [{ ...selection, ...patch }] },
        ),
        /^view-changed:/,
      );
    }

    memory.meta.version = "updated";

    assert.match(
      await runCardTool(
        memory,
        tail.tool,
        tail.args,
      ),
      /^view-changed:.*\nrestart map/,
    );

    for (const more of [
      "unknown",
      "doors -1",
      "doors 1.2",
      "doors 9007199254740992",
      "page:broken",
    ]) {
      assert.match(
        await runCardTool(
          memory,
          "map",
          { queries: [{ prefix: "src/area", more }] },
        ),
        /^invalid-input:/,
      );
    }

    const exhausted = await runCardTool(
      sql,
      "map",
      { queries: [{ prefix: "src/area", more: "doors 3" }] },
    );

    assert.match(exhausted, /start 3.*shown 0.*remaining 0.*complete/);
    assert.equal(pages(exhausted).length, 0);

    assert.match(
      await runCardTool(
        sql,
        "map",
        { queries: [{ prefix: "src/area", more: "doors 4" }] },
      ),
      /^invalid-input:/,
    );
  }

  finally {
    db.close();
  }
});

it("delivers oversized manual all through bounded map sections without losing doors", async () => {
  const files = Object.fromEntries(
    Array.from({ length: 200 }, (_, index) => {
      const file = `src/area/${"x".repeat(500)}${index}.js`;

      const target = decl(
        file,
        `fn${index}`,
        1,
      );

      return [
        [file, [target]],
        [
          `use${index}.js`,
          [
            fact(
              `use${index}.js`,
              "call",
              target.name,
              1,
              { origin: { file, symbol: target.symbol } },
            ),
          ],
        ],
      ];
    }).flat(),
  );

  const graph = project(files);
  graph.meta.version = "map-contract";

  let reply = await runCardTool(
    graph,
    "map",
    { queries: [{ prefix: "src/area", more: "all" }] },
  );

  const received: string[] = [];
  let requests = 0;

  for (;;) {
    assert.ok(requests++ < 20);
    assert.ok(reply.length <= 64_000);
    assert.doesNotMatch(reply, /response-too-large|view-changed/);

    received.push(
      ...[...reply.matchAll(/^\s*(fn\d+)\s/gm)].map((match) => match[1]!),
    );

    const next = pages(reply)[0];

    if (!next) break;

    reply = await runCardTool(
      graph,
      next.tool,
      next.args,
    );
  }

  assert.equal(received.length, 200);
  assert.equal(new Set(received).size, 200);
});
