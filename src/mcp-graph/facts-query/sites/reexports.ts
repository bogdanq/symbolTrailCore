/** Адреса реэкспортов из сохранённых рёбер и витрин экспортов. Не runtime-связи. */
import { asIndex } from "../../load";
import type { FactPoint, FactSite, QuerySource } from "../../types";
import { graphForRow } from "../shared";
import { factsOf } from "../../store";
import type { ExportSite } from "../../../code-index/file-graph";
import { exportDeclaration } from "../../../code-index/fact-graph";

export function reexportSites(
  src: QuerySource,
  of: FactPoint,
): {
  sites: FactSite[];
  note?: string;
} {
  const index = asIndex(src);
  const home = graphForRow(index, of);

  if (
    !of.symbol ||
    !(home.fileMap[of.file]?.in ?? []).some((edge) => edge.kind === "reexport")
  )
    return { sites: [] };

  let unresolved = false;
  const resolved = new Map<string, ReturnType<typeof exportDeclaration>>();

  const matches = (target: ExportSite | undefined): boolean => {
    if (target?.file !== of.file) return false;

    const key =
      target.offset == null ? `line:${target.line}` : `offset:${target.offset}`;

    if (!resolved.has(key))
      resolved.set(key, exportDeclaration(factsOf(home, of.file), target));

    const declaration = resolved.get(key);

    if (!declaration) unresolved = true;

    return declaration?.symbol === of.symbol;
  };

  const queue = [{ graph: home, file: of.file }];
  const visited = new Set<string>();
  const sites: FactSite[] = [];

  for (const point of queue) {
    const { graph, file } = point;
    const key = JSON.stringify([graph.repo ?? graph.sql?.repo, file]);

    if (visited.has(key)) continue;

    visited.add(key);

    for (const edge of graph.fileMap[file]?.in ?? []) {
      if (edge.kind !== "reexport") continue;

      const repo = edge.repo ?? graph.repo;
      const consumer = graphForRow(index, { file: edge.from, repo });
      const node = consumer.fileMap[edge.from];

      if (!node) continue;

      const star = edge.specifiers.includes("*");

      const names = star
        ? Object.keys(graph.fileMap[file]?.exports ?? {})
        : edge.specifiers;

      let matched = false;

      for (const name of names) {
        const target = node.exports[name];

        if (star && name === "default") continue;

        if (!matches(target)) continue;

        matched = true;

        sites.push({
          file: node.id,
          repo: consumer.repo ?? repo,
          line: edge.nameLine?.[name] ?? edge.line,
          role: "import",
          importKind: "reexport",
          name,
          origin: { file: of.file, symbol: of.symbol, repo: of.repo },
        });
      }

      if (matched) queue.push({ graph: consumer, file: node.id });
    }
  }

  return {
    sites,
    ...(unresolved
      ? {
          note: "reexports unresolved: export position is missing or ambiguous; reindex sources; complete covers resolved places only",
        }
      : {}),
  };
}
