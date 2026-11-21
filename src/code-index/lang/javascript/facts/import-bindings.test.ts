import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts, factsFromRoot } from "./extract.ts";
import { parseFile } from "../parser.ts";
import { parseModule } from "../parse-module.ts";

const EXPECTED_BINDINGS = [
  {
    name: "Default",
    declKind: "variable",
    importBinding: { source: "pkg", importedName: "default" },
  },
  {
    name: "check",
    declKind: "variable",
    importBinding: { source: "pkg", importedName: "guard" },
  },
  {
    name: "SymbolFlags",
    declKind: "variable",
    importBinding: { source: "pkg", importedName: "SymbolFlags" },
  },
  {
    name: "fs",
    declKind: "variable",
    importBinding: { source: "node:fs", importedName: "*" },
  },
  {
    name: "local",
    declKind: "variable",
    importBinding: { source: "./local", importedName: "local" },
  },
];

for (const extension of ["js", "ts"]) {
  it(`emits named, default and namespace import bindings (${extension})`, () => {
    const source = `import Default, { guard as check, SymbolFlags } from "pkg";
import * as fs from "node:fs";
import { local } from "./local";
import "side-effect";
check();
SymbolFlags.Value;
fs.readFile();
`;

    const facts = parseModule(source, `use.${extension}`).facts;

    const declarations = facts.filter((fact) => fact.role === "decl");

    assert.deepEqual(
      declarations.map(({ name, declKind, importBinding }) => ({
        name,
        declKind,
        importBinding,
      })),
      EXPECTED_BINDINGS,
    );

    for (const declaration of declarations) {
      assert.equal(
        source.slice(declaration.name_start, declaration.name_end),
        declaration.name,
      );

      assert.ok(declaration.signature);
      assert.match(declaration.signature, /^import /);
    }

    const check = declarations.find((fact) => fact.name === "check");

    const fs = declarations.find((fact) => fact.name === "fs");

    assert.ok(check);
    assert.ok(fs);

    assert.equal(
      source.slice(check.span_start, check.span_end),
      "guard as check",
    );

    assert.equal(source.slice(fs.span_start, fs.span_end), "* as fs");

    assert.equal(
      facts.some((fact) => fact.role !== "decl" && fact.line <= 4),
      false,
    );
  });
}

it("keeps local name coordinates on multiline aliases without source text", () => {
  const source = `/* 😀 */
import {
  original as
    renamed,
} from "pkg";
renamed();
`;

  const root = parseFile("use.ts", source);
  const { facts } = factsFromRoot(root, "use.ts");

  const binding = facts.find((fact) => fact.role === "decl");

  assert.ok(binding);
  assert.equal(binding.name, "renamed");
  assert.equal(binding.line, 4);
  assert.equal(binding.name_start, source.indexOf("renamed"));
  assert.equal(binding.name_end, source.indexOf("renamed") + "renamed".length);
  assert.equal(binding.span_start, source.indexOf("original"));
  assert.equal(binding.span_end, binding.name_end);

  assert.deepEqual(binding.importBinding, {
    source: "pkg",
    importedName: "original",
  });

  assert.equal(
    binding.signature,
    source.slice(source.indexOf("import"), source.indexOf(";\n") + 1),
  );
});

it("distinguishes statement-wide and per-specifier type-only imports", () => {
  const source = `import type DefaultType from "types";
import type * as TypeSpace from "types";
import type { A as LocalA } from "types";
import { type B as LocalB, value } from "mixed";
let a: LocalA;
`;

  const facts = extractFacts(source, "use.ts").facts;

  const bindings = facts.filter((fact) => fact.importBinding);

  assert.deepEqual(
    bindings.map(({ name, declKind, importBinding }) => ({
      name,
      declKind,
      importBinding,
    })),
    [
      {
        name: "DefaultType",
        declKind: "type",
        importBinding: {
          source: "types",
          importedName: "default",
          typeOnly: true,
        },
      },
      {
        name: "TypeSpace",
        declKind: "type",
        importBinding: { source: "types", importedName: "*", typeOnly: true },
      },
      {
        name: "LocalA",
        declKind: "type",
        importBinding: { source: "types", importedName: "A", typeOnly: true },
      },
      {
        name: "LocalB",
        declKind: "type",
        importBinding: { source: "mixed", importedName: "B", typeOnly: true },
      },
      {
        name: "value",
        declKind: "variable",
        importBinding: { source: "mixed", importedName: "value" },
      },
    ],
  );

  assert.equal(facts.filter((fact) => fact.role === "type").length, 1);
});
