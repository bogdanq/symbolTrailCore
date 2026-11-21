import type {
  FileEdgeDirection,
  FileEdgeRow,
  FileEdgeName,
} from "@/api/files/types";
import { fileLineHref } from "@/shared/utils/address";
import { specifierText } from "@/shared/utils/metrics";
import type { EdgeCardModel, EdgeListModel, EdgeName } from "../types/edges";

export function edgeModels(
  world: string,
  repo: string,
  direction: FileEdgeDirection,
  rows: readonly FileEdgeRow[],
): EdgeListModel {
  const local: EdgeCardModel[] = [];
  const groups = new Map<string, EdgeCardModel[]>();

  for (const row of rows) {
    const otherRepo = direction === "in" ? row.fromRepo : row.toRepo;

    const card = edgeModel(
      world,
      direction,
      row,
    );

    if (otherRepo === repo) {
      local.push(card);

      continue;
    }

    let group = groups.get(otherRepo);

    if (!group) {
      group = [];
      groups.set(otherRepo, group);
    }

    group.push(card);
  }

  return {
    empty: rows.length === 0,
    local,
    groups: [...groups].map(([groupRepo, edges]) => ({
      repo: groupRepo,
      edges,
    })),
  };
}

function edgeModel(
  world: string,
  direction: FileEdgeDirection,
  edge: FileEdgeRow,
): EdgeCardModel {
  const incoming = direction === "in";
  const repo = incoming ? edge.fromRepo : edge.toRepo;
  const file = incoming ? edge.fromFile : edge.toFile;
  const onlySite = edge.namesTotal === 1 ? edge.names[0]?.declaration : null;

  const titleLine = incoming
    ? edge.line
    : onlySite?.file === file
      ? onlySite.line
      : undefined;

  return {
    id: edge.id,
    key: String(edge.id),
    fileHref: fileLineHref(
      world,
      repo,
      file,
      titleLine ?? undefined,
    ),
    fileLabel: file,
    kind: edge.kind,
    line: edge.line ?? undefined,
    lineHref: incoming
      ? fileLineHref(
          world,
          repo,
          file,
          edge.line ?? undefined,
        )
      : undefined,
    namesSource: { world, direction, edge },
  };
}

export function edgeNameModels(
  world: string,
  direction: FileEdgeDirection,
  edge: FileEdgeRow,
  names: readonly FileEdgeName[],
): EdgeName[] {
  const incoming = direction === "in";

  return names.map((name) => {
    const line = name.line ?? edge.line ?? undefined;

    const sourceHref = fileLineHref(
      world,
      edge.fromRepo,
      edge.fromFile,
      line,
    );

    const declarationHref = name.declaration
      ? fileLineHref(
          world,
          edge.toRepo,
          name.declaration.file,
          name.declaration.line,
        )
      : null;

    return {
      key: `${edge.id}:${name.ord}`,
      label: specifierText(
        edge.kind,
        name.name,
        edge.toFile,
      ),
      line,
      lineHref: incoming ? sourceHref : undefined,
      nameHref: incoming ? sourceHref : declarationHref,
    };
  });
}
