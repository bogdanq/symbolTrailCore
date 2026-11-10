/** Граф для тестов карточек. Вызов хелпера сам по себе не тест. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Fact, FactsMap } from "../../../code-index/fact-graph/index.ts";
import type { Node } from "../../../code-index/file-graph/types.ts";
import { graphFromMaps } from "../../load.ts";
import type { FileMap, GraphData } from "../../types.ts";
import { file } from "../fixtures.ts";

export type FileSpec = {
  facts: Fact[];
  tag?: "test";
  absPath?: string;
  exports?: string[];
  in?: Node["in"];
  out?: Node["out"];
};

export function decl(
  fileId: string,
  name: string,
  line: number,
  extra: Partial<Fact> = {},
): Fact {
  const kind = extra.declKind ?? "function";

  return {
    role: "decl",
    name,
    symbol: `${fileId}///${name}/${kind}`,
    line,
    declKind: kind,
    ...extra,
  };
}

export function fact(
  fileId: string,
  role: Fact["role"],
  name: string,
  line: number,
  extra: Partial<Fact> = {},
): Fact {
  return {
    role,
    name,
    symbol: `${fileId}//${name}/${role}${line}`,
    line,
    ...extra,
  };
}

export function project(
  files: Record<string, Fact[] | FileSpec>,
  root = "/proj",
): GraphData {
  const fileMap: FileMap = {};
  const factsMap: FactsMap = {};

  for (const [id, spec] of Object.entries(files)) {
    const body = Array.isArray(spec) ? { facts: spec } : spec;
    const exports: Node["exports"] = {};

    for (const name of body.exports ?? []) {
      const hit = body.facts.find(
        (item) => item.role === "decl" && item.name === name,
      );

      exports[name] = { file: id, line: hit?.line ?? 1 };
    }

    fileMap[id] = file(id, {
      ...(body.absPath ? { absPath: body.absPath } : {}),
      ...(body.tag ? { tag: body.tag } : {}),
      ...(body.in ? { in: body.in } : {}),
      ...(body.out ? { out: body.out } : {}),
      exports,
    });

    factsMap[id] = { facts: body.facts };
  }

  return graphFromMaps(
    fileMap,
    factsMap,
    { root },
  );
}

export function withFiles<T>(
  sources: Record<string, string>,
  run: (root: string, abs: Record<string, string>) => T,
): T {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "card-"));
  const abs: Record<string, string> = {};
  let pending = false;

  try {
    for (const [id, text] of Object.entries(sources)) {
      const full = path.join(root, id);

      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, text);
      abs[id] = full;
    }

    const result = run(root, abs);

    if (result instanceof Promise) {
      pending = true;

      return result.finally(() => {
        fs.rmSync(root, { recursive: true, force: true });
      }) as T;
    }

    return result;
  }

  finally {
    if (!pending) fs.rmSync(root, { recursive: true, force: true });
  }
}

export function nextCount(text: string, tool: string): number {
  return text.split(`next ${tool}(`).length - 1;
}
