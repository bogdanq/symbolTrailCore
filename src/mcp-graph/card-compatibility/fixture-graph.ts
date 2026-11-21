/** Карты и связи фиксированного мира, независимо от его Git-истории. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractFacts } from "../../code-index/lang/index.ts";
import type { Fact, FactsMap } from "../../code-index/fact-graph/index.ts";
import type { FileMap } from "../types.ts";
import { neighborFiles } from "./fixture-sources.ts";

type Declaration = { file: string; fact: Fact };
type Declarations = ReadonlyMap<string, Declaration>;

export function fixtureDeclaration(
  declarations: Declarations,
  name: string,
): Declaration {
  const declaration = declarations.get(name);

  if (!declaration) throw new Error(`Missing fixture declaration: ${name}`);

  return declaration;
}

export function fixtureMaps(
  root: string,
  repo: string,
  code: Record<string, string>,
) {
  const facts: FactsMap = Object.fromEntries(
    Object.entries(code).map(([file, source]) => [
      file,
      { facts: extractFacts(source, file).facts },
    ]),
  );

  const { files, declarations } = writeSources(
    root,
    code,
    facts,
  );

  linkFacts(
    facts,
    declarations,
    repo,
  );

  linkFiles(files);

  return { files, facts, declarations };
}

function writeSources(
  root: string,
  code: Record<string, string>,
  facts: FactsMap,
) {
  const declarations = new Map<string, Declaration>();
  const files: FileMap = {};

  for (const [file, body] of Object.entries(facts)) {
    const absPath = join(root, file);
    const node = { id: file, absPath, in: [], out: [], exports: {} };

    mkdirSync(join(absPath, ".."), { recursive: true });
    writeFileSync(absPath, code[file]!);

    files[file] = node;

    if (file.endsWith(".test.js")) files[file]!.tag = "test";

    for (const fact of body.facts) {
      if (fact.role !== "decl") continue;

      if (!fact.importBinding) declarations.set(fact.name, { file, fact });

      if (!fact.parent && fact.name !== "driver") {
        files[file]!.exports[fact.name] = { file, line: fact.line };
      }
    }
  }

  return { files, declarations };
}

function linkFacts(
  facts: FactsMap,
  declarations: Declarations,
  repo: string,
): void {
  const target = fixtureDeclaration(declarations, "target");
  const alias = fixtureDeclaration(declarations, "alias");

  for (const [file, body] of Object.entries(facts)) {
    for (const fact of body.facts) {
      if (fact.role === "decl") continue;

      if (fact.name === "childForFieldName") {
        fact.lib = { pkg: "tree-sitter", name: fact.name, i: 0 };

        continue;
      }

      const resolved =
        fact.name === "alias" ? target : declarations.get(fact.name);

      if (!resolved) continue;

      fact.origin = {
        file: resolved.file,
        symbol: resolved.fact.symbol,
        repo: fact.name === "target" && repo === "beta" ? "alpha" : repo,
      };

      if (fact.name === "alias") {
        fact.binding = { file: alias.file, symbol: alias.fact.symbol };
      }

      if (file === "area/use.js") fact.likely = "imported";
    }
  }
}

function linkFiles(files: FileMap): void {
  const edges: [string, string][] = [
    ["cycle-a.js", "cycle-b.js"],
    ["cycle-b.js", "cycle-a.js"],
    ["area/use.js", "area/api.js"],
    ...neighborFiles.map((file): [string, string] => [file, "area/api.js"]),
  ];

  for (const [from, to] of edges) {
    files[from]!.out.push({ to, kind: "import", specifiers: [], line: 1 });
    files[to]!.in.push({ from, kind: "import", specifiers: [], line: 1 });
  }
}
