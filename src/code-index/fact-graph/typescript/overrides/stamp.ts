import type { Project } from "../../../ts-runtime/sync.ts";
import type { Fact, FactsMap } from "../../model/types.ts";
import type { Node } from "../../../file-graph/types.ts";
import { factPosition } from "../session/queries.ts";
import type { OriginHit } from "../../resolution/origin.ts";
import type { TscSession } from "../../semantic/session.ts";
import { originFiles } from "../../resolution/paths.ts";
import { symbolsAt } from "../symbols/queries.ts";
import { OverrideTargets } from "./targets.ts";

type MethodPosition = { fact: Fact; pos: number };

function methodPositions(
  session: TscSession,
  fileId: string,
  facts: readonly Fact[],
): MethodPosition[] {
  const methods: MethodPosition[] = [];

  for (const fact of facts) {
    if (fact.role !== "decl" || fact.declKind !== "method") continue;

    if (!fact.overrides || fact.overrides !== fact.name) continue;

    const pos = factPosition(
      session,
      fileId,
      fact,
    );

    if (pos == null) {
      delete fact.overrides;
      continue;
    }

    methods.push({ fact, pos });
  }

  return methods;
}

function stampFileOverrides(
  session: TscSession,
  project: Project,
  file: Node,
  facts: readonly Fact[],
  targets: OverrideTargets,
): void {
  const methods = methodPositions(
    session,
    file.id,
    facts,
  );

  if (methods.length === 0) return;

  const checker = project.checker;

  const symbols = symbolsAt(
    checker,
    file.absPath,
    methods.map((method) => method.pos),
    project.program,
  );

  for (const [index, { fact, pos }] of methods.entries()) {
    let hit: OriginHit | undefined;

    try {
      const raw = symbols
        ? symbols[index]
        : checker.getSymbolAtPosition(file.absPath, pos);

      if (!raw) {
        delete fact.overrides;
        continue;
      }

      hit = targets.resolve(raw);
    }

    catch {
      delete fact.overrides;
      continue;
    }

    if (hit && hit.symbol !== fact.symbol) fact.overrides = hit.symbol;

    else delete fact.overrides;
  }
}

export function stampOverridesTsc(
  session: TscSession,
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  ids?: ReadonlySet<string>,
) {
  const { project } = session;

  const targets = new OverrideTargets(
    session,
    factsMap,
    project.checker,
  );

  for (const file of originFiles(fileMap, ids)) {
    stampFileOverrides(
      session,
      project,
      file,
      factsMap[file.id]?.facts ?? [],
      targets,
    );
  }
}
