import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import { nodeId } from "@/shared/utils/node-id";
import { inPrefix } from "../prefix";
import { RepoGraphBuilder } from "./builder";
import { declIndex, narrowest, originHere } from "./declarations";
import { calledOutside, doorsOf, fanInOf } from "./doors";
import { neighborGraph } from "./neighbors";
import { filesWithoutTests, rowsWithoutTests, testNodeIds } from "./visibility";
import type { RepoGraph } from "./types";

function insideGraph(
  repo: string,
  prefix: string,
  rows: readonly ChainRow[],
  graph: RepoGraphBuilder,
): void {
  const decls = declIndex(rows);

  for (const row of rows) {
    if (row.role !== "call" || row.originSymbol === null) {
      continue;
    }

    if (
      !inPrefix(row.file, prefix) ||
      !originHere(
        row,
        repo,
        prefix,
      )
    ) {
      continue;
    }

    const enclosing = narrowest(
      decls.spans.get(`${row.repo}\0${row.file}`) ?? [],
      row.line,
    );

    if (enclosing === null) {
      continue;
    }

    const caller = enclosing;
    const callee = row.originSymbol;
    const callerFile = decls.files.get(caller) ?? row.file;
    const calleeFile = decls.files.get(callee) ?? row.originFile ?? row.file;

    graph.addNode({
      id: nodeId(repo, caller),
      type: "symbol",
      label: decls.names.get(caller) ?? row.name,
      file: callerFile,
    });

    graph.addNode({
      id: nodeId(repo, callee),
      type: "symbol",
      label: decls.names.get(callee) ?? row.name,
      file: calleeFile,
    });

    graph.addEdge(nodeId(repo, caller), nodeId(repo, callee));
  }
}

export function mapView(
  repo: string,
  prefix: string,
  files: readonly FileSlice[],
  rows: readonly ChainRow[],
  hideTest: boolean,
): RepoGraph {
  const graph = new RepoGraphBuilder();
  const hidden = hideTest ? testNodeIds(files) : null;
  const shownFiles = hidden === null ? files : filesWithoutTests(files, hidden);
  const shownRows = hidden === null ? rows : rowsWithoutTests(rows, hidden);

  const outside = calledOutside(
    shownRows,
    repo,
    prefix,
  );

  const fanIn = fanInOf(shownRows, outside);

  const doors = doorsOf(
    repo,
    shownFiles,
    outside,
    prefix,
    fanIn,
    graph,
  );

  insideGraph(
    repo,
    prefix,
    shownRows,
    graph,
  );

  neighborGraph({ repo, prefix, files: shownFiles, doors, graph });

  return graph.build();
}
