import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "../../../code-index/lang";
import type { LibCard } from "../../../code-index/fact-graph";
import {
  openIndex,
  readFileSkeleton,
  readLibs,
  writeRepo,
} from "../../../sqlite/store";
import { parseMcpCall } from "../../cli/parse-call";
import { collectDelivery as runCardTool } from "../../context-delivery-fixture";
import { graphFromMaps, indexFromMaps } from "../../load";
import type { QuerySource } from "../../types";
import { graphQuery } from "../graph";
import { project, withFiles } from "./fixture";
import { setCardLimits } from "./shared/limits";

const SOURCE = `function host() {
  invoke(); invoke(); invoke();
  target;
  let value: Model;
  local();
}
function local() {}
`;

const LIBRARIES: LibCard[] = [
  { pkg: "first", name: "work", signature: "export function work(): void" },
  {
    pkg: "first",
    name: "work",
    signature: "export function work(value: number): void",
  },
  { pkg: "second", name: "work" },
  { pkg: "first", name: "value", signature: "export const value: number" },
  { pkg: "first", name: "Model" },
];

function libraryGraph(root: string, abs: string) {
  const facts = extractFacts(SOURCE, "host.ts").facts;

  const local = facts.find(
    (row) => row.role === "decl" && row.name === "local",
  );

  assert.ok(local);

  let calls = 0;

  for (const row of facts) {
    if (row.role === "call" && row.name === "invoke") {
      const i = calls++;
      const card = LIBRARIES[i];

      assert.ok(card);

      row.lib = { pkg: card.pkg, name: card.name, i };
    }

    if (row.role === "ref" && row.name === "target")
      row.lib = { pkg: "first", name: "value", i: 3 };

    if (row.role === "type" && row.name === "Model")
      row.lib = { pkg: "first", name: "Model", i: 4 };

    if (row.role === "call" && row.name === "local")
      row.origin = { file: "host.ts", symbol: local.symbol };
  }

  const graph = project({ "host.ts": { absPath: abs, facts } }, root);

  graph.libs = LIBRARIES;

  return graph;
}

async function libraryCards(src: QuerySource) {
  return Promise.all([
    runCardTool(
      src,
      "callees",
      {
        queries: [{ file: "host.ts", symbol: "host" }],
      },
    ),
    runCardTool(
      src,
      "shape",
      { queries: [{ name: "invoke" }] },
    ),
    runCardTool(
      src,
      "find",
      { queries: [{ name: "target", raw: true }] },
    ),
    runCardTool(
      src,
      "find",
      { queries: [{ name: "Model" }] },
    ),
  ]);
}

function assertLibrarySources(
  results: Awaited<ReturnType<typeof libraryCards>>,
): void {
  const [callees, shape, read, type] = results;

  for (const text of [callees, shape]) {
    assert.match(text, /source first · work · export function work\(\): void/);

    assert.match(
      text,
      /source first · work · export function work\(value: number\): void/,
    );

    assert.match(text, /source second · work/);
    assert.doesNotMatch(text, /undefined|node_modules/);
  }

  assert.match(callees, /definitions=1/);
  assert.match(callees, /local function host\.ts:7/);
  assert.doesNotMatch(callees, /work function|work .*\.d\.ts/);
  assert.match(read, /source first · value · export const value: number/);
  assert.match(type, /source first · Model/);
}

it("renders library sources for calls, reads and types with map/SQL parity", () =>
  withFiles({ "host.ts": SOURCE }, async (root, abs) => {
    const graph = libraryGraph(root, abs["host.ts"]);
    const expected = await libraryCards(graph);
    assertLibrarySources(expected);

    const uses = graphQuery(graph, {
      file: "host.ts",
      symbol: "host",
      view: "depends",
      limit: 100,
    });

    assert.deepEqual(uses.sites.find((site) => site.role === "type")?.lib, {
      pkg: "first",
      name: "Model",
    });

    const db = openIndex(":memory:");

    try {
      writeRepo(
        db,
        "app",
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          libs: graph.libs,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root, at: "library-sources" },
      );

      const stored = graphFromMaps(
        readFileSkeleton(db, "app"),
        {},
        { root },
        { libs: readLibs(db, "app") },
      );

      stored.sql = { db, repo: "app" };
      const sql = indexFromMaps([stored], { root });
      sql.db = db;

      assert.deepEqual(await libraryCards(sql), expected);
    }

    finally {
      db.close();
    }
  }));

it("keeps the correct library source on continuation pages", () =>
  withFiles({ "host.ts": SOURCE }, async (root, abs) => {
    const graph = libraryGraph(root, abs["host.ts"]);
    setCardLimits(graph, { CALLEES_LIST: 1 });

    const first = await runCardTool(
      graph,
      "callees",
      {
        queries: [{ file: "host.ts", symbol: "host" }],
      },
    );

    assert.match(first, /source first · work · export function work\(\): void/);
    assert.doesNotMatch(first, /source second · work/);

    const line = first.split("\n").find((row) => row.startsWith("page "));

    assert.ok(line, first);
    const next = parseMcpCall(line.slice(5));
    assert.ok(!("error" in next));

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.match(rest, /source second · work/);

    assert.match(
      rest,
      /source first · work · export function work\(value: number\): void/,
    );

    assert.doesNotMatch(
      rest,
      /source first · work · export function work\(\): void/,
    );

    const changed = libraryGraph(root, abs["host.ts"]);
    setCardLimits(changed, { CALLEES_LIST: 1 });

    const call = changed.factsMap["host.ts"].facts.find(
      (row) => row.role === "call" && row.name === "invoke",
    );

    assert.ok(call);

    call.lib = { pkg: "replacement", name: "work" };

    assert.match(
      await runCardTool(
        changed,
        next.tool,
        next.args,
      ),
      /^view-changed:/,
    );
  }));
