/** Публичные адресные чтения: несколько пакетов, перегрузки и изоляция снимков. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  openIndex,
  sqlBindingDeclarations,
  sqlCallableDeclsBySymbols,
  sqlDeclarations,
  sqlNameBySymbol,
  sqlNamesBySymbols,
  writeRepo,
  type RepoMaps,
} from "./store";

it("preserves overloads and callable order across batches without duplicating addresses or mixing repositories", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fact-batch-"));
  const db = openIndex(path.join(root, "index.sqlite"));

  try {
    const maps: RepoMaps = {
      fileMap: {},
      factsMap: {},
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    };

    const files = Array.from(
      { length: 205 },
      (_, index) => `f-${String(index).padStart(3, "0")}.ts`,
    );

    for (const file of files) {
      maps.fileMap[file] = {
        id: file,
        absPath: path.join(root, file),
        out: [],
        in: [],
        exports: {},
      };

      maps.factsMap[file] = {
        facts: [
          {
            role: "decl",
            name: "run",
            symbol: `${file}///run/function`,
            line: 1,
            declKind: "function",
            signature: "function run(): void",
          },
          {
            role: "decl",
            name: "value",
            symbol: `${file}///value/variable`,
            line: 2,
            declKind: "variable",
          },
        ],
      };
    }

    const firstFile = files[0]!;
    const first = maps.factsMap[firstFile]!.facts[0]!;

    maps.factsMap[firstFile]!.facts.push({
      ...first,
      line: 3,
      signature: "function run(value: string): void",
    });

    maps.factsMap[firstFile]!.facts.push({
      role: "call",
      name: "callOnly",
      symbol: `${firstFile}///callOnly/call`,
      line: 4,
    });

    for (const repo of ["app", "decoy"]) {
      writeRepo(
        db,
        repo,
        maps,
        { root, at: "one" },
      );
    }

    const targets = files.map((file) => ({
      repo: "app",
      file,
      symbol: `${file}///run/function`,
    }));

    const selected = [
      ...[...targets].reverse(),
      targets[0]!,
      { repo: "app", file: "missing.ts", symbol: "missing" },
    ];

    const declarations = sqlDeclarations(db, selected);

    assert.equal(declarations.length, files.length + 1);
    assert.ok(declarations.every((row) => row.repo === "app"));

    assert.deepEqual(
      declarations
        .filter((row) => row.file === firstFile)
        .map((row) => row.fact),
      [first, maps.factsMap[firstFile]!.facts[2]],
    );

    assert.deepEqual(
      sqlCallableDeclsBySymbols(db, selected).map((row) => row.fact.symbol),
      [first.symbol, ...targets.map((target) => target.symbol)],
    );

    const bindings = sqlBindingDeclarations(db, selected);

    assert.equal(bindings.length, files.length);

    assert.ok(
      bindings.every((row) => row.repo === "app" && row.fact.name === "value"),
    );

    assert.deepEqual(sqlDeclarations(db, []), []);
    assert.deepEqual(sqlBindingDeclarations(db, []), []);
    assert.deepEqual(sqlCallableDeclsBySymbols(db, []), []);

    const nameTargets = [
      ...selected,
      { repo: "app", file: firstFile, symbol: `${firstFile}///callOnly/call` },
    ];

    const names = sqlNamesBySymbols(db, nameTargets);

    assert.equal(names.length, files.length + 1);
    assert.ok(names.every((row) => row.repo === "app"));

    for (const row of names) {
      assert.equal(
        row.name,
        sqlNameBySymbol(
          { db, repo: row.repo },
          row.file,
          row.symbol,
        ),
      );
    }

    assert.equal(names.find((row) => row.name === "callOnly")?.file, firstFile);
    assert.deepEqual(sqlNamesBySymbols(db, []), []);
  }

  finally {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
