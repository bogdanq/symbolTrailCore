/** Счётчики известных объявлений без повторного поиска имени и чтения тела. */
import {
  prefetchRelations,
  prefetchTypeRelations,
  prefetchExportDeclarations,
  withQueryRead,
} from "../../store";
import type { DeclRow, QuerySource } from "../../types";
import { ofFromLocated } from "../locate";
import { capSites } from "../shared";
import { impactSites } from "../sites/impact";
import { bindingUsageReader } from "../sites/binding-usage";
import { reexportSites } from "../sites/reexports";
import { metricOfSites } from "./metric";

type Summary = { fanIn: number; testCall: number; consumers: number };

export function summarizeDeclarations(
  src: QuerySource,
  rows: readonly DeclRow[],
  options: { reexports?: boolean } = {},
): Map<DeclRow, Summary> {
  return withQueryRead(() => {
    const targets = rows.map((row) => ({
      symbol: row.fact.symbol,
      repo: row.repo,
    }));

    prefetchRelations(src, targets);
    prefetchTypeRelations(src, rows);
    prefetchExportDeclarations(src, rows);

    const bindings = bindingUsageReader(src, targets);
    const summaries = new Map<DeclRow, Summary>();

    for (const row of rows) {
      const located = {
        fileId: row.file,
        fact: row.fact,
        name: row.fact.name,
        repo: row.repo,
      };

      const of = ofFromLocated(located);

      const sites = impactSites(
        src,
        {},
        located,
        bindings,
      );

      if (options.reexports) sites.push(...reexportSites(src, of).sites);

      const unique = capSites(sites, Infinity).sites;

      const { fanIn, testCall } = metricOfSites(
        src,
        of,
        unique,
        [],
      );

      summaries.set(row, { fanIn, testCall, consumers: unique.length });
    }

    return summaries;
  });
}
