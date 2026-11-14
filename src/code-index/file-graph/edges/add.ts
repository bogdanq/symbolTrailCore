import type { InEdge, Node, OutEdge } from "../types.ts";
import { edgeKey, sameEdge } from "./identity.ts";
import type { EdgeIndexes } from "./indexes.ts";
import type { EdgeDetails, EdgeInput } from "./model.ts";
import { mergeNameLine, mergeSpecifierEdge } from "./specifiers.ts";

type EdgeAccess<T> = {
  index?: Map<string, T>;
  file: (edge: T) => string;
  create: (details: EdgeDetails) => T;
};

function edgeFields(input: EdgeInput): EdgeDetails {
  const lines = mergeNameLine(undefined, input.nameLine);

  return {
    kind: input.kind,
    specifiers: input.specifiers,
    ...(input.sideEffect ? { sideEffect: input.sideEffect } : {}),
    ...(input.importRange ? { importRange: { ...input.importRange } } : {}),
    ...(input.line != null ? { line: input.line } : {}),
    ...(lines ? { nameLine: lines } : {}),
    ...(input.repo ? { repo: input.repo } : {}),
  };
}

function upsertEdge<T extends EdgeDetails>(
  edges: T[],
  input: EdgeInput,
  access: EdgeAccess<T>,
  indexes?: EdgeIndexes,
): void {
  const key = edgeKey(input);

  const existing = access.index
    ? access.index.get(key)
    : edges.find((edge) =>
        sameEdge(
          access.file(edge),
          edge,
          input,
        ),
      );

  if (existing) {
    mergeSpecifierEdge(
      existing,
      input,
      indexes,
    );

    return;
  }

  const edge = access.create(edgeFields(input));
  edges.push(edge);
  access.index?.set(key, edge);
}

export function addOutgoingEdge(
  node: Node,
  input: EdgeInput,
  indexes?: EdgeIndexes,
): void {
  upsertEdge(
    node.out,
    input,
    {
      index: indexes?.out(node),
      file: (edge) => edge.to,
      create: (details): OutEdge => ({ to: input.file, ...details }),
    },
    indexes,
  );
}

export function addIncomingEdge(
  node: Node,
  input: EdgeInput,
  indexes?: EdgeIndexes,
): void {
  upsertEdge(
    node.in,
    input,
    {
      index: indexes?.in(node),
      file: (edge) => edge.from,
      create: (details): InEdge => ({
        from: input.file,
        ...details,
        specifiers: [...details.specifiers],
      }),
    },
    indexes,
  );
}
