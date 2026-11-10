/** Места импортов с исходными адресами и именами. */
import { importConsumers } from "../../import-walk";
import { exportDeclaration } from "../../../code-index/fact-graph/index.ts";
import type { ExportSite } from "../../../code-index/file-graph/index.ts";
import { exportDeclarationsOf } from "../../store/index.ts";
import type { FactSite, GraphData } from "../../types";

export function importSites(
  graph: GraphData,
  fileId: string,
  symbol?: string,
  of?: { file: string; symbol?: string; repo?: string },
): FactSite[] {
  const exports = graph.fileMap[fileId]?.exports ?? {};

  const exact =
    of?.symbol && Object.values(exports).some((site) => site.offset != null);

  const facts = exact ? exportDeclarationsOf(graph, fileId) : [];
  const resolved = new Map<string, string | undefined>();

  const matchesExport = exact
    ? (target: ExportSite, name: string): boolean => {
        if (target.offset == null) return name === symbol;

        const key = JSON.stringify([target.file, target.line, target.offset]);

        if (!resolved.has(key))
          resolved.set(key, exportDeclaration(facts, target)?.symbol);

        return resolved.get(key) === of.symbol;
      }
    : undefined;

  return importConsumers(
    graph.fileMap,
    fileId,
    symbol,
    matchesExport,
  ).flatMap((c) =>
    (c.specifiers.length ? c.specifiers : ["*"]).map((name) => {
      const site: FactSite = {
        file: c.file,
        role: "import",
        name: c.sideEffect ? fileId : name,
      };

      const line = c.nameLine?.[name] ?? c.line;

      if (line != null) site.line = line;

      const repo = c.repo ?? graph.repo;

      if (repo) site.repo = repo;

      if (c.sideEffect) {
        site.sideEffect = true;
        site.origin = { file: fileId };

        if (of?.repo ?? graph.repo) site.origin.repo = of?.repo ?? graph.repo;
      }

      if (of?.repo) {
        site.origin = { file: of.file, repo: of.repo };

        if (of.symbol && !c.sideEffect) site.origin.symbol = of.symbol;
      }

      return site;
    }),
  );
}
