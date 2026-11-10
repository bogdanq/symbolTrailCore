import { mergeNameLine, type InEdge } from "../../code-index/file-graph";
import type { ImportConsumer } from "./types";

type ConsumerDraft = Omit<ImportConsumer, "specifiers"> & {
  names: Set<string>;
};

function pickedNameLine(
  edge: InEdge,
  names: string[],
): Record<string, number> | undefined {
  const lines: [string, number][] = [];

  for (const name of names) {
    const at =
      edge.nameLine && Object.prototype.hasOwnProperty.call(edge.nameLine, name)
        ? edge.nameLine[name]
        : edge.line;

    if (at != null) lines.push([name, at]);
  }

  return lines.length > 0 ? Object.fromEntries(lines) : undefined;
}

function consumerRow(draft: ConsumerDraft): ImportConsumer {
  const row: ImportConsumer = {
    file: draft.file,
    specifiers: [...draft.names].sort(),
  };

  if (draft.line != null) row.line = draft.line;

  const nameLine = Object.entries(draft.nameLine ?? {}).filter(
    ([, line]) => line !== draft.line,
  );

  if (nameLine.length > 0) row.nameLine = Object.fromEntries(nameLine);

  if (draft.repo) row.repo = draft.repo;

  if (draft.sideEffect) row.sideEffect = true;

  return row;
}

export class ImportConsumerCollection {
  private readonly byFile = new Map<string, ConsumerDraft>();

  constructor(private readonly targetId: string) {}

  add(edge: InEdge, names: string[]): void {
    if (edge.from === this.targetId && !edge.repo) return;

    const key = `${edge.repo ?? ""}|${edge.from}|${edge.sideEffect ? "side-effect" : "names"}`;
    let draft = this.byFile.get(key);

    if (!draft) {
      draft = { file: edge.from, names: new Set(), line: edge.line };

      if (edge.repo) draft.repo = edge.repo;

      if (edge.sideEffect) draft.sideEffect = true;

      this.byFile.set(key, draft);
    }

    if (names.length === 0) draft.names.add("*");

    else for (const name of names) draft.names.add(name);

    if (edge.line != null)
      draft.line =
        draft.line == null ? edge.line : Math.min(draft.line, edge.line);

    const lines = mergeNameLine(
      draft.nameLine,
      edge.sideEffect ? undefined : pickedNameLine(edge, names),
    );

    if (lines) draft.nameLine = lines;
  }

  rows(): ImportConsumer[] {
    return [...this.byFile.values()]
      .sort(
        (a, b) =>
          (a.repo ?? "").localeCompare(b.repo ?? "") ||
          a.file.localeCompare(b.file),
      )
      .map(consumerRow);
  }
}
