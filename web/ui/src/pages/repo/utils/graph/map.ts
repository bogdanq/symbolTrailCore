import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import type { CanvasNode } from "@/shared/components/graph-canvas";
import {
  declarationAt,
  indexDeclarations,
  isGraphUse,
} from "@/shared/utils/graph-relations";
import { nodeId } from "@/shared/utils/node-id";
import { inPrefix } from "../prefix";
import { RepoGraphBuilder } from "./builder";
import { calledOutside, doorsOf, fanInOf } from "./doors";
import { neighborGraph } from "./neighbors";
import { filesWithoutTests, rowsWithoutTests, testNodeIds } from "./visibility";
import type { RepoGraph } from "./types";

function symbolNode(
  repo: string,
  symbol: string,
  location: { name: string; file: string; declKind?: ChainRow["declKind"] },
): CanvasNode {
  return {
    id: nodeId(repo, symbol),
    type: "symbol",
    label: location.name,
    file: location.file,
    ...(location.declKind === undefined ? {} : { declKind: location.declKind }),
  };
}

function insideGraph(
  repo: string,
  prefix: string,
  rows: readonly ChainRow[],
  graph: RepoGraphBuilder,
): void {
  const { bySymbol, byFile } = indexDeclarations(rows);

  for (const row of rows) {
    if (!isGraphUse(row)) continue;

    if (
      !inPrefix(row.file, prefix) ||
      row.originFile === null ||
      !inPrefix(row.originFile, prefix) ||
      (row.originRepo !== null && row.originRepo !== repo)
    ) {
      continue;
    }

    const enclosing = declarationAt(byFile, row);

    if (enclosing === null) {
      continue;
    }

    const from = symbolNode(
      repo,
      enclosing.symbol,
      bySymbol.get(enclosing.symbol) ?? row,
    );

    const to = symbolNode(
      repo,
      row.originSymbol,
      bySymbol.get(row.originSymbol) ?? {
        name: row.name,
        file: row.originFile,
      },
    );

    graph.addNode(from);
    graph.addNode(to);

    graph.addEdge(
      from.id,
      to.id,
      row.role,
      { name: row.name, line: row.line },
    );
  }

  addParentEdges(
    repo,
    prefix,
    bySymbol,
    graph,
  );
}

function addParentEdges(
  repo: string,
  prefix: string,
  declarations: ReadonlyMap<string, ChainRow>,
  graph: RepoGraphBuilder,
): void {
  const visible = new Set(graph.nodes.keys());

  for (const decl of declarations.values()) {
    if (
      !decl.parent ||
      decl.parent === decl.symbol ||
      !inPrefix(decl.file, prefix)
    )
      continue;

    const parent = declarations.get(decl.parent);

    if (!parent || !inPrefix(parent.file, prefix)) continue;

    if (
      !visible.has(nodeId(repo, parent.symbol)) &&
      !visible.has(nodeId(repo, decl.symbol))
    )
      continue;

    const from = symbolNode(
      repo,
      parent.symbol,
      parent,
    );

    const to = symbolNode(
      repo,
      decl.symbol,
      decl,
    );

    graph.addNode(from);
    graph.addNode(to);

    graph.addEdge(
      from.id,
      to.id,
      "parent",
    );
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
