/** Фикстуры публичных SQL-операций для импортных объявлений. */
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { Fact, LibCard } from "../code-index/fact-graph";
import { openIndex, writeRepo, type RepoMaps } from "./store.ts";

const LIBRARIES: LibCard[] = [
  { pkg: "external", name: "foo" },
  { pkg: "external", name: "foo", signature: "foo(number)" },
  { pkg: "external", name: "foo", signature: "foo(string)" },
  { pkg: "external", name: "*" },
  { pkg: "external", name: "default" },
];

function importDeclarations(): Fact[] {
  return [
    {
      role: "decl",
      declKind: "variable",
      name: "localFoo",
      symbol: "a.ts///localFoo/variable",
      line: 1,
      importBinding: { source: "external", importedName: "foo" },
      lib: { pkg: "external", name: "foo", i: 0 },
    },
    {
      role: "decl",
      declKind: "variable",
      name: "localType",
      symbol: "a.ts///localType/variable",
      line: 2,
      importBinding: {
        source: "external/types",
        importedName: "foo",
        typeOnly: true,
      },
      lib: { pkg: "external", name: "foo", i: 0 },
    },
    {
      role: "decl",
      declKind: "variable",
      name: "ns",
      symbol: "a.ts///ns/variable",
      line: 3,
      importBinding: { source: "external", importedName: "*" },
      lib: { pkg: "external", name: "*", i: 3 },
    },
    {
      role: "decl",
      declKind: "variable",
      name: "unusedDefault",
      symbol: "a.ts///unusedDefault/variable",
      line: 4,
      importBinding: { source: "external/default", importedName: "default" },
      lib: { pkg: "external", name: "default", i: 4 },
    },
  ];
}

function importUses(
  declarations: readonly Fact[],
  libs: readonly LibCard[],
): Fact[] {
  const useCases = [
    ["ref", 0, 0],
    ["type", 1, 0],
    ["call", 0, 1],
    ["call", 0, 2],
    ["ref", 2, 3],
  ] as const;

  return useCases.map(([role, declarationIndex, libraryIndex], index) => {
    const declaration = declarations[declarationIndex];
    const card = libs[libraryIndex];
    assert.ok(declaration);
    assert.ok(card);

    return {
      role,
      name: declaration.name,
      symbol: `a.ts//${index}/${declaration.name}/${role}`,
      line: index + 5,
      binding: { file: "a.ts", symbol: declaration.symbol },
      lib: { pkg: card.pkg, name: card.name, i: libraryIndex },
    };
  });
}

export function importBindingFixture(t: TestContext, resolveOnly: boolean) {
  const db = openIndex(":memory:");
  t.after(() => db.close());

  const libs = LIBRARIES.map((card) => ({ ...card }));

  const declarations = importDeclarations();
  const uses = importUses(declarations, libs);

  const maps: RepoMaps = {
    fileMap: {
      "a.ts": {
        id: "a.ts",
        absPath: "/app/a.ts",
        out: [],
        in: [],
        exports: {},
      },
    },
    factsMap: { "a.ts": { facts: [...declarations, ...uses] } },
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
    libs,
  };

  writeRepo(
    db,
    "app",
    maps,
    { root: "/app", at: "test" },
  );

  if (resolveOnly) {
    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "test" },
      { files: [], resolve: ["a.ts"], edges: [], exports: [], blame: [] },
    );
  }

  return { db, sql: { db, repo: "app" }, maps, libs, declarations, uses };
}

export function cardOf(fact: Fact, libraries: readonly LibCard[] | undefined) {
  assert.ok(fact.lib);
  const index = fact.lib.i;
  assert.ok(index != null);
  const card = libraries?.[index];
  assert.ok(card);

  return card;
}

export function localImportMaps() {
  const provider: Fact = {
    role: "decl",
    declKind: "function",
    name: "provider",
    symbol: "provider.ts///provider/function",
    line: 1,
  };

  const origin = { file: "provider.ts", symbol: provider.symbol };

  const imported: Fact = {
    role: "decl",
    declKind: "variable",
    name: "local",
    symbol: "entry.ts///local/variable",
    line: 1,
    importBinding: { source: "./provider", importedName: "provider" },
    origin,
  };

  const ordinary: Fact = {
    role: "decl",
    declKind: "variable",
    name: "ordinary",
    symbol: "entry.ts///ordinary/variable",
    line: 2,
    origin,
  };

  const use: Fact = {
    role: "call",
    name: "local",
    symbol: "entry.ts///local/call",
    line: 3,
    origin,
    binding: { file: "entry.ts", symbol: imported.symbol },
  };

  const maps: RepoMaps = {
    fileMap: Object.fromEntries(
      ["provider.ts", "entry.ts"].map((file) => [
        file,
        { id: file, absPath: `/app/${file}`, out: [], in: [], exports: {} },
      ]),
    ),
    factsMap: {
      "provider.ts": { facts: [provider] },
      "entry.ts": { facts: [imported, ordinary, use] },
    },
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };

  return { maps, provider, imported, use };
}
