import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { withFixture } from "../../test/pipeline.ts";
import { buildFileGraph } from "./build.ts";
import { createJavascriptPack } from "../lang/index.ts";
import { buildFactsMap } from "../fact-graph/builder/build.ts";
import { openIndex, readParsedFiles, writeRepo } from "../../sqlite/store.ts";

for (const extension of ["js", "ts"]) {
  it(`передаёт синтаксис и цели импортов независимо от идентичности карты (${extension})`, () => {
    withFixture(
      {
        [`entry.${extension}`]: `import { value } from "./value"; export const result = value();`,
        [`value.${extension}`]: "export function value() { return 1; }",
      },
      (root) => {
        const built = buildFileGraph(root, createJavascriptPack(root));
        const raw = structuredClone(built.parsed);

        const expected = buildFactsMap(built.fileMap, {
          context: built.context,
          deferTypes: true,
        });

        const transferred = structuredClone({
          fileMap: built.fileMap,
          context: built.context,
        });

        for (const file of built.allFilePaths) fs.unlinkSync(file);

        const actual = buildFactsMap(transferred.fileMap, {
          context: transferred.context,
          deferTypes: true,
        });

        assert.deepEqual(actual, expected);
        assert.deepEqual(built.parsed, raw);
        assert.deepEqual(transferred.context.parsed, raw);

        assert.deepEqual(
          actual[`entry.${extension}`]?.facts.find(
            (fact) => fact.name === "value" && fact.role === "call",
          )?.origin?.file,
          `value.${extension}`,
        );
      },
    );
  });
}

it("writer сохраняет только явно переданный синтаксис для исходной и скопированной карты", () => {
  withFixture({ "entry.js": "export const value = 1;" }, (root) => {
    const built = buildFileGraph(root, createJavascriptPack(root));
    const db = openIndex(path.join(root, "index.sqlite"));

    const maps = {
      factsMap: {},
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    const meta = { root, at: "test", configuration: {} };
    const syntax = Object.fromEntries(built.parsed);

    try {
      for (const [name, fileMap] of [
        ["original", built.fileMap],
        ["copied", { ...built.fileMap }],
      ] as const) {
        writeRepo(
          db,
          name,
          { ...maps, fileMap, syntax },
          meta,
        );

        assert.equal(readParsedFiles(db, name).size, 1);

        writeRepo(
          db,
          `${name}-without-syntax`,
          { ...maps, fileMap },
          meta,
        );

        assert.equal(readParsedFiles(db, `${name}-without-syntax`).size, 0);
      }
    }

    finally {
      db.close();
    }
  });
});

it("file builder использует явный источник байтов и переиспользует полный разбор", () => {
  withFixture({ "entry.js": "export const disk = 1;" }, (root) => {
    let reads = 0;

    const first = buildFileGraph(
      root,
      createJavascriptPack(root),
      {
        readSource: () => {
          reads += 1;

          return {
            bytes: Buffer.from("export const captured = 1;"),
            hash: "captured",
          };
        },
      },
    );

    const second = buildFileGraph(
      root,
      createJavascriptPack(root),
      {
        parsed: first.parsed,
        readSource: () => {
          throw new Error("Повторное чтение готового разбора");
        },
      },
    );

    assert.equal(reads, 1);
    assert.deepEqual(second.parsed, first.parsed);
    assert.ok(second.fileMap["entry.js"]?.exports.captured);
    assert.equal(second.fileMap["entry.js"]?.exports.disk, undefined);
  });
});
