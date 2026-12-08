/** Вспомогательные подсказки не входят в число потребителей и не имеют страниц. */
import type { FactSite, QuerySource } from "../../../types";
import { limitOf, oneLine } from "../shared";
import { groupsByRepo, type RepoSection } from "../shared/repo";
import type { ContextModel } from "./model";

function short(text: string, limit = 240): string {
  const value = oneLine(text);

  return value.length > limit ? value.slice(0, limit) + "… (truncated)" : value;
}

export function callerMetadata(
  src: QuerySource,
  model: Pick<ContextModel, "of" | "similar" | "git" | "issue">,
  sites: readonly FactSite[],
): { lines: string[]; sections: RepoSection[] } {
  const lines: string[] = [];

  const known = new Set(
    sites
      .filter((site) => site.parent)
      .map((site) =>
        JSON.stringify([site.repo ?? model.of.repo, site.file, site.parent]),
      ),
  );

  known.add(JSON.stringify([model.of.repo, model.of.file, model.of.symbol]));

  const similar = (model.similar ?? [])
    .filter(
      (hit) =>
        !known.has(
          JSON.stringify([hit.repo ?? model.of.repo, hit.file, hit.symbol]),
        ),
    )
    .slice(0, limitOf(src, "CONTEXT_SIMILAR"));

  const sections = groupsByRepo(
    similar.map((hit) => ({ ...hit, repo: hit.repo ?? model.of.repo })),
  ).map((group) => ({
    repo: group.repo,
    lines: [
      "similar hints (bounded; not consumers)",
      ...group.items.map(
        (hit) => `similar ${short(hit.file)} ${short(hit.symbol ?? hit.name)}`,
      ),
    ],
  }));

  if (model.git) {
    const { sha, author, stale } = model.git;
    const parts = ["git"];

    if (sha) parts.push(short(sha, 80));

    if (author) parts.push(short(author, 120));

    if (stale) parts.push("stale working-tree");

    if (parts.length > 1) lines.push(parts.join(" "));
  }

  if (model.issue)
    lines.push(
      `issue ${short(model.issue.id, 80)} ${short(model.issue.title)}`,
    );

  return { lines, sections };
}
