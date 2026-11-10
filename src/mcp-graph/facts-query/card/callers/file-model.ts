/** Модель объявлений файла и числа всех ролей потребителей экспортов. */
import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import { asIndex } from "../../../load.ts";
import type { DeclRow, QuerySource } from "../../../types.ts";
import { summarizeDeclarations } from "../../graph/declaration-summary.ts";
import { locatePoint } from "../../locate/index.ts";
import { factsOf, graphForRow } from "../../shared.ts";
import { errorCard } from "../shared/index.ts";
import type { CallersArgs } from "./args.ts";
import { exportedDeclarations } from "./file-exports.ts";

type FileModel = {
  fileId: string;
  repo?: string;
  decls: Fact[];
  fanIn: Map<string, number>;
  testCall: Map<string, number>;
  consumers: Map<string, number>;
};

export function loadFileModel(
  src: QuerySource,
  args: CallersArgs,
): { error: string } | FileModel {
  const located = locatePoint(src, { file: args.file, repo: args.repo });

  if ("error" in located) {
    return {
      error: errorCard(located.error.error ?? "Нет точки", located.error.hits),
    };
  }

  const index = asIndex(src);

  const graph = graphForRow(index, {
    file: located.fileId,
    repo: located.repo ?? args.repo,
  });

  const fileId = located.fileId;
  const repo = located.repo ?? graph.repo;

  const decls = factsOf(graph, fileId).filter((f) => f.role === "decl");

  const exportsOf = graph.fileMap[fileId]?.exports ?? {};

  const fanIn = new Map<string, number>();
  const testCall = new Map<string, number>();
  const consumers = new Map<string, number>();

  const exported = exportedDeclarations(
    fileId,
    decls,
    exportsOf,
  );

  const rows = new Map<Fact, DeclRow>();

  for (const target of exported.values()) {
    if (!rows.has(target))
      rows.set(target, { file: fileId, fact: target, repo });
  }

  const summaries = summarizeDeclarations(
    src,
    [...rows.values()],
    { reexports: true },
  );

  for (const [fact, target] of exported) {
    const summary = summaries.get(rows.get(target)!);

    if (!summary) continue;

    const symbol = fact.symbol;

    fanIn.set(symbol, summary.fanIn);
    testCall.set(symbol, summary.testCall);
    consumers.set(symbol, summary.consumers);
  }

  return {
    fileId,
    ...(repo ? { repo } : {}),
    decls,
    fanIn,
    testCall,
    consumers,
  };
}
