/** Метрики используют полный набор связей, включая тесты и места за страницей. */
import { asIndex } from "../../load";
import type {
  FactPoint,
  FactSite,
  FactsQuery,
  FactsEnvelope,
  QuerySource,
} from "../../types";
import { graphForRow, isTestFile } from "../shared";
import { impactSites, parentSites } from "../sites";
import { withLocated } from "./located";

/** Вызов полученного значения не увеличивает счётчик вызовов его фабрики. */
export function isDirectCall(site: FactSite): boolean {
  return site.role === "call" && !site.resultUsage;
}

export function metricOfSites(
  src: QuerySource,
  of: FactPoint,
  sites: readonly FactSite[],
  body: readonly FactSite[],
  home: Pick<FactPoint, "file" | "repo"> | null = of,
): NonNullable<FactsEnvelope["metric"]> {
  const index = asIndex(src);
  const callerFiles = new Set<string>();
  let fanIn = 0;
  let testCall = 0;
  let fanOut = 0;

  for (const site of sites) {
    if (
      !isDirectCall(site) ||
      (home && site.file === home.file && site.repo === home.repo)
    )
      continue;

    fanIn += 1;
    callerFiles.add(JSON.stringify([site.repo, site.file]));

    if (isTestFile(graphForRow(index, site), site.file)) testCall += 1;
  }

  for (const site of body) {
    if (site.role === "call") fanOut += 1;
  }

  return { fanIn, fanOut, testCall, fragilityCallers: callerFiles.size };
}

/**
 * Числа located decl. Callers — impact `role: "call"` вне файла объявления
 * (repo + file), включая `tag: "test"`, без вызовов результата и без капа.
 * fan-out — `role: "call"` в теле (`parentSites`), локальные и исходящие.
 * `sites` пустые, сниппетов нет, суммы чисел в конверте нет.
 */
export function metricEnvelope(
  src: QuerySource,
  filled: FactsQuery,
): FactsEnvelope {
  return withLocated(
    src,
    filled,
    (located, of) => {
      const callers = impactSites(
        src,
        filled,
        located,
      );

      const symbol = located.fact?.symbol;

      const body = symbol
        ? parentSites(
            src,
            symbol,
            located.repo ?? filled.repo,
          )
        : [];

      return {
        of,
        count: 0,
        sites: [],
        metric: metricOfSites(
          src,
          of,
          callers,
          body,
        ),
      };
    },
  );
}
