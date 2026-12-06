import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import { formatNumber } from "@/shared/utils/format";
import { externalFanInByFile } from "@/shared/utils/metrics";
import { nodeId } from "@/shared/utils/node-id";
import { inPrefix } from "../prefix";
import type { Door } from "./types";
import type { RepoGraphBuilder } from "./builder";

export function calledOutside(
  rows: readonly ChainRow[],
  repo: string,
  prefix: string,
): Set<string> {
  const files = new Set<string>();

  for (const row of rows) {
    if (row.role !== "call" || row.originFile === null) {
      continue;
    }

    if (row.originRepo !== null && row.originRepo !== repo) {
      continue;
    }

    if (!inPrefix(row.originFile, prefix)) {
      continue;
    }

    if (inPrefix(row.file, prefix)) {
      continue;
    }

    files.add(row.originFile);
  }

  return files;
}

export function doorsOf(
  repo: string,
  files: readonly FileSlice[],
  outside: ReadonlySet<string>,
  prefix: string,
  fanIn: ReadonlyMap<string, number>,
  graph: RepoGraphBuilder,
): Map<string, Door[]> {
  const byFile = new Map<string, Door[]>();

  for (const file of files) {
    if (file.repo !== repo) {
      continue;
    }

    for (const [name, site] of Object.entries(file.exports)) {
      if (!inPrefix(site.file, prefix) || !outside.has(site.file)) {
        continue;
      }

      const id = nodeId(repo, `door/${site.file}/${name}`);
      const door: Door = { id, name, file: site.file };
      const list = byFile.get(file.id) ?? [];
      list.push(door);
      byFile.set(file.id, list);
      const count = fanIn.get(site.file) ?? 0;

      graph.addNode({
        id,
        type: "symbol",
        label: `${name} ${site.file}:${site.line} fanIn ${formatNumber(count)}`,
        file: site.file,
      });
    }
  }

  return byFile;
}

export function fanInOf(
  rows: readonly ChainRow[],
  files: ReadonlySet<string>,
): Map<string, number> {
  const all = externalFanInByFile(rows);
  const totals = new Map<string, number>();

  for (const file of files) {
    totals.set(file, all.get(file) ?? 0);
  }

  return totals;
}
