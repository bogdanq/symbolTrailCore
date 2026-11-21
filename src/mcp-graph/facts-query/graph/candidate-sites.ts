/** Возможные использования проходят ту же подстановку библиотек, что и точные. */
import { factsByCandidate } from "../../store";
import { factToSite, type QuerySource } from "../../types";
import { attachLib } from "../shared";

export function candidateSites(
  src: QuerySource,
  target: Parameters<typeof factsByCandidate>[1],
  sourceRepo?: string,
) {
  const sites = factsByCandidate(
    src,
    target,
    sourceRepo,
  ).map((row) =>
    factToSite(
      row.file,
      row.fact,
      undefined,
      row.repo,
    ),
  );

  attachLib(src, sites);

  return sites;
}
