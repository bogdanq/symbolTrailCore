import assert from "node:assert/strict";
import path from "node:path";
import { type Fact, type FactsMap } from "../../../src/code-index/fact-graph";
import { contextCard } from "../../../src/mcp-graph/facts-query/card";
import { graphQuery } from "../../../src/mcp-graph/facts-query";
import { graphFromMaps, indexFromMaps } from "../../../src/mcp-graph/load";
import type {
  FileMap,
  GraphData,
  QuerySource,
} from "../../../src/mcp-graph/types";
import {
  openIndex,
  readFactsMap,
  readFileSkeleton,
  writeRepo,
} from "../../../src/sqlite/store";

const REACT_TYPES = `declare module "react" {
  export interface LazyExoticComponent<T> {
    (): unknown;
    readonly _result: T;
  }
  export function lazy<T>(
    load: () => Promise<{ default: T }>
  ): LazyExoticComponent<T>;
  const React: { lazy: typeof lazy };
  export default React;
}`;

export function fixtureFiles(
  files: Record<string, string>,
): Record<string, string> {
  return {
    "react.d.ts": REACT_TYPES,
    "tsconfig.json": JSON.stringify({
      compilerOptions: {
        allowJs: true,
        checkJs: true,
        jsx: "preserve",
        target: "ESNext",
        module: "ESNext",
        moduleResolution: "bundler",
      },
      include: ["**/*"],
    }),
    ...files,
  };
}

export function declaration(
  factsMap: FactsMap,
  file: string,
  name: string,
): Fact {
  const fact = factsMap[file]?.facts.find(
    (candidate) => candidate.role === "decl" && candidate.name === name,
  );

  assert.ok(fact, `${file}: declaration ${name}`);

  return fact;
}

export function assertLocalBinding(
  factsMap: FactsMap,
  file: string,
  name: string,
  target?: Fact["origin"],
): Fact {
  const variable = declaration(
    factsMap,
    file,
    name,
  );

  const origin = { file, symbol: variable.symbol };

  const call = factsMap[file]!.facts.find(
    (fact) => fact.role === "call" && fact.name === name,
  );

  assert.ok(call, `${name}: JSX usage`);
  assert.deepEqual(call.origin, target ?? origin);
  assert.deepEqual(call.binding, origin);

  assert.equal(
    call.originResolution?.target,
    target ? "declaration" : "binding",
  );

  return call;
}

export function assertCallers(
  source: QuerySource,
  file: string,
  symbol: string,
  names: string[],
  repo?: string,
  line?: number,
): void {
  const query = {
    file,
    symbol,
    ...(repo ? { repo } : {}),
    ...(line != null ? { line } : {}),
  };

  const envelope = graphQuery(source, query);

  assert.equal(envelope.error, undefined);

  const calls = envelope.sites.filter((site) => site.role === "call");

  const card = contextCard(source, { ...query, direction: "incoming" });

  for (const name of names) {
    assert.ok(
      calls.some((call) => call.name === name),
      `${symbol}: missing caller ${name}\n${card}`,
    );

    assert.ok(card.includes(name), card);
  }
}

export function withStoredGraphs(
  root: string,
  graphs: GraphData[],
  run: (source: QuerySource) => void,
): void {
  const database = path.join(root, "lazy-bindings.sqlite");
  const writer = openIndex(database);

  try {
    for (const graph of graphs) {
      writeRepo(
        writer,
        graph.repo!,
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root: graph.meta.root, at: "lazy-bindings" },
      );
    }
  }

  finally {
    writer.close();
  }

  const reader = openIndex(database);

  try {
    const restored = graphs.map((graph) => {
      const repo = graph.repo!;

      const expected = Object.fromEntries(
        Object.entries(graph.factsMap).filter(
          ([, entry]) => entry.facts.length > 0,
        ),
      );

      assert.deepEqual(readFactsMap(reader, repo), expected);

      const stored = graphFromMaps(
        readFileSkeleton(reader, repo),
        {},
        graph.meta,
        { repo },
      );

      stored.sql = { db: reader, repo };

      return stored;
    });

    const index = indexFromMaps(restored, { root });
    index.db = reader;
    index.dbPath = database;
    run(index);
  }

  finally {
    reader.close();
  }
}

export function graphOf(root: string, fileMap: FileMap, factsMap: FactsMap) {
  return graphFromMaps(
    fileMap,
    factsMap,
    { root },
    { repo: "app" },
  );
}
