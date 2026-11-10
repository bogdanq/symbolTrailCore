import type { ChainRow } from "@/api/chain/types";
import type { FileSlice } from "@/api/files/types";
import type { ExportRef, ExportRefRole } from "@/api/exports/types";

type ExportPlace = {
  file: string;
  line: number;
};

export function exportRefs(
  rows: readonly ChainRow[],
  repo: string,
  site: ExportPlace,
  name: string,
  files: readonly FileSlice[] = [],
): ExportRef[] {
  const decl = declOf(
    rows,
    repo,
    site,
    name,
  );

  const seen = new Set<string>();
  const refs: ExportRef[] = [];

  if (decl) {
    for (const row of rows) {
      if (!pointsAt(row, decl)) {
        continue;
      }

      const role = roleOf(row);

      pushRef(
        refs,
        seen,
        {
          repo: row.repo,
          file: row.file,
          line: row.line,
          role,
        },
      );
    }
  }

  for (const item of importRefs(
    files,
    repo,
    site.file,
    name,
  )) {
    pushRef(
      refs,
      seen,
      item,
    );
  }

  refs.sort(byPlace);

  return refs;
}

function declOf(
  rows: readonly ChainRow[],
  repo: string,
  site: ExportPlace,
  name: string,
): ChainRow | undefined {
  const inFile: ChainRow[] = [];

  for (const row of rows) {
    if (row.role !== "decl" || row.repo !== repo || row.file !== site.file) {
      continue;
    }

    inFile.push(row);
  }

  const namedLine = pick(
    inFile,
    (row) =>
      row.line === site.line &&
      row.name === name &&
      row.declKind !== "parameter",
  );

  if (namedLine) {
    return namedLine;
  }

  const onLine = pick(inFile, (row) => row.line === site.line);

  if (onLine) {
    return onLine;
  }

  return pick(inFile, (row) => row.name === name);
}

function pick(
  rows: readonly ChainRow[],
  match: (row: ChainRow) => boolean,
): ChainRow | undefined {
  let best: ChainRow | undefined;

  for (const row of rows) {
    if (!match(row)) {
      continue;
    }

    if (!best || betterDecl(row, best)) {
      best = row;
    }
  }

  return best;
}

function betterDecl(next: ChainRow, best: ChainRow): boolean {
  const nextParam = next.declKind === "parameter";
  const bestParam = best.declKind === "parameter";

  if (nextParam !== bestParam) {
    return bestParam;
  }

  if (next.line !== best.line) {
    return next.line < best.line;
  }

  return next.symbol < best.symbol;
}

function pointsAt(row: ChainRow, decl: ChainRow): boolean {
  if (row.role !== "call" && row.role !== "ref" && row.role !== "type") {
    return false;
  }

  if (row.originSymbol !== decl.symbol || row.originFile !== decl.file) {
    return false;
  }

  return (row.originRepo ?? row.repo) === decl.repo;
}

function roleOf(row: ChainRow): ExportRefRole {
  if (row.role === "call") {
    return "call";
  }

  if (row.role === "type") {
    return "type";
  }

  if (row.access === "write") {
    return "write";
  }

  return "read";
}

function pushRef(refs: ExportRef[], seen: Set<string>, item: ExportRef): void {
  const key = `${item.repo}\0${item.file}\0${item.line}\0${item.role}`;

  if (seen.has(key)) {
    return;
  }

  seen.add(key);
  refs.push(item);
}

function importRefs(
  files: readonly FileSlice[],
  repo: string,
  fileId: string,
  name: string,
): ExportRef[] {
  const nodes = new Map<string, FileSlice>();

  for (const file of files) {
    nodes.set(`${file.repo}\0${file.id}`, file);
  }

  const seenBarrel = new Set<string>();
  const queue: { repo: string; id: string }[] = [];

  const enqueue = (nextRepo: string, id: string): void => {
    const key = `${nextRepo}\0${id}`;

    if (seenBarrel.has(key)) {
      return;
    }

    seenBarrel.add(key);
    queue.push({ repo: nextRepo, id });
  };

  enqueue(repo, fileId);

  for (const home of files) {
    if (home.repo !== repo) {
      continue;
    }

    const site = home.exports[name];

    if (!site || site.file !== fileId) {
      continue;
    }

    enqueue(home.repo, home.id);
  }

  const refs: ExportRef[] = [];
  let head = 0;

  while (head < queue.length) {
    const next = queue[head];
    head += 1;

    if (next === undefined) {
      continue;
    }

    const home = nodes.get(`${next.repo}\0${next.id}`);

    if (!home) {
      continue;
    }

    for (const edge of home.in) {
      const fromRepo = edge.repo ?? home.repo;

      if (edge.kind === "reexport") {
        if (
          !brings(
            home,
            edge,
            fileId,
            name,
          )
        ) {
          continue;
        }

        enqueue(fromRepo, edge.from);

        continue;
      }

      if (
        edge.kind !== "import" ||
        !brings(
          home,
          edge,
          fileId,
          name,
        )
      ) {
        continue;
      }

      if (fromRepo === repo && edge.from === fileId) {
        continue;
      }

      const line = edge.nameLine?.[name] ?? edge.line;

      if (line == null) {
        continue;
      }

      refs.push({
        repo: fromRepo,
        file: edge.from,
        line,
        role: "import",
      });
    }
  }

  return refs;
}

function brings(
  node: FileSlice,
  edge: FileSlice["in"][number],
  targetId: string,
  name: string,
): boolean {
  const specs = edge.specifiers.length > 0 ? edge.specifiers : ["*"];

  if (!specs.includes("*")) {
    return specs.includes(name);
  }

  if (node.exports[name]?.file === targetId) {
    return true;
  }

  return node.id === targetId;
}

function byPlace(a: ExportRef, b: ExportRef): number {
  if (a.repo !== b.repo) {
    return a.repo < b.repo ? -1 : 1;
  }

  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }

  if (a.line !== b.line) {
    return a.line - b.line;
  }

  if (a.role !== b.role) {
    return a.role < b.role ? -1 : 1;
  }

  return 0;
}
