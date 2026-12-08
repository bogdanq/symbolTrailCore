/** Одна выборка влияния для списка, метрик, сводки и тестовой секции context. */
import type { Fact, LibCard } from "../../../code-index/fact-graph";
import { asIndex } from "../../load";
import type {
  DeclRow,
  FactPoint,
  FactSite,
  FactsEnvelope,
  FactsQuery,
  QuerySource,
} from "../../types";
import { withQueryRead } from "../../store";
import { factToSite } from "../../types";
import { attachLib } from "../shared";
import { ofFromLocated } from "../locate";
import { graphForRepo } from "../shared";
import { attachGitIssue } from "./git";
import { attachSimilar } from "./similar";
import { metricOfSites } from "./metric";
import { callerTarget, type CandidateSelection } from "./caller-target";
import { callerSites } from "./caller-sites";
import { candidateSites } from "./candidate-sites";

type CallerSelection = {
  of: FactPoint;
  declKind?: Fact["declKind"];
  library?: LibCard;
  declaration?: DeclRow;
  sites: FactSite[];
  body: FactSite[];
  possible: FactSite[];
  choices?: FactSite;
  notes: string[];
  metric: NonNullable<FactsEnvelope["metric"]>;
} & Pick<FactsEnvelope, "similar" | "git" | "issue">;

type CallerTarget = Exclude<
  ReturnType<typeof callerTarget>,
  { error: unknown }
>;

function callerNotes(target: CallerTarget, reexportNote?: string): string[] {
  const notes = [];
  const { selected, note } = target;

  if (note) notes.push(note);

  if (selected) {
    const role =
      selected.fact?.referenceKind === "property-key"
        ? "key"
        : selected.fact?.role;

    notes.push(
      `selected ${selected.fileId}:${selected.fact?.line} ${role} ${selected.name}${selected.repo ? ` repo ${selected.repo}` : ""}`,
    );
  }

  if (reexportNote) notes.push(reexportNote);

  return notes;
}

function callerMetadata(
  src: QuerySource,
  query: FactsQuery,
  target: CallerTarget,
  metadata: FactsEnvelope,
): void {
  if (target.library) return;

  const of = ofFromLocated(target.located);
  const graph = graphForRepo(asIndex(src), of.repo);

  const targetQuery = target.selected
    ? {
        ...query,
        file: of.file,
        symbol: of.symbol,
        line: of.line,
        repo: of.repo,
      }
    : query;

  attachSimilar(
    src,
    graph,
    targetQuery,
    attachGitIssue(
      graph,
      targetQuery,
      metadata,
    ),
  );
}

export function queryCallers(
  src: QuerySource,
  query: FactsQuery,
  candidate?: CandidateSelection,
): CallerSelection | { error: FactsEnvelope } {
  return withQueryRead(() => {
    const target = callerTarget(
      src,
      query,
      candidate,
    );

    if ("error" in target) return { error: target.error };

    const { located, library } = target;
    const of = ofFromLocated(located);

    const { sites, body, note } = target.choices
      ? { sites: [], body: [], note: undefined }
      : callerSites(
          src,
          query,
          located,
          library,
        );

    const { possible, choices } = callerCandidateRelations(
      src,
      query,
      target,
    );

    // Полный набор входящих связей не проходит через сокращения generic-страницы finish.
    const metadata: FactsEnvelope = { of, count: sites.length, sites };

    callerMetadata(
      src,
      query,
      target,
      metadata,
    );

    return {
      declKind: located.fact?.declKind,
      declaration:
        located.fact?.role === "decl"
          ? { file: of.file, repo: of.repo, fact: located.fact }
          : undefined,
      ...(library ? { library } : {}),
      of,
      sites,
      body,
      possible,
      ...(choices ? { choices } : {}),
      notes: callerNotes(target, note),
      similar: metadata.similar,
      git: metadata.git,
      issue: metadata.issue,
      metric: metricOfSites(
        src,
        of,
        sites,
        body,
        library ? null : of,
      ),
    };
  });
}

function callerCandidateRelations(
  src: QuerySource,
  query: FactsQuery,
  target: Exclude<ReturnType<typeof callerTarget>, { error: unknown }>,
) {
  const { located, library } = target;

  if (!target.choices) {
    return {
      possible: candidateSites(
        src,
        library
          ? { kind: "library", card: library }
          : {
              kind: "indexed",
              file: located.fileId,
              symbol: located.fact?.symbol ?? "",
              repo: located.repo,
            },
        library ? (located.repo ?? query.repo) : undefined,
      ),
    };
  }

  const point = target.choices;

  const choices = point.fact
    ? factToSite(
        point.fileId,
        point.fact,
        undefined,
        point.repo,
      )
    : undefined;

  if (choices) attachLib(src, [choices]);

  return { possible: [], choices };
}
