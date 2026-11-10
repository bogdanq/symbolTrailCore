/** Выбор карточек библиотек через полную и resolution-only запись. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact, LibCard } from "../code-index/fact-graph";
import {
  openIndex,
  readLibs,
  readRepo,
  sqlFactsOfFile,
  writeRepo,
  type RepoMaps,
} from "./store.ts";

it("сохраняет приоритет индекса и отклоняет неоднозначные карточки", () => {
  const db = openIndex(":memory:");

  const libs: LibCard[] = [
    { pkg: "alpha", name: "shared", signature: "shared(number)" },
    { pkg: "alpha", name: "shared", signature: "shared(string)" },
    { pkg: "alpha", name: "unique", signature: "alpha.unique()" },
    { pkg: "beta", name: "unique", signature: "beta.unique()" },
    { pkg: "alpha", name: "duplicate", signature: "duplicate()" },
    { pkg: "alpha", name: "duplicate", signature: "duplicate()" },
  ];

  const references: Fact["lib"][] = [
    { pkg: "alpha", name: "shared", i: 1 },
    { pkg: "alpha", name: "shared" },
    { pkg: "alpha", name: "unique", i: 0 },
    { pkg: "beta", name: "unique" },
    { pkg: "missing", name: "shared", i: 0 },
    { pkg: "alpha", name: "unique", i: 999 },
    { pkg: "alpha", name: "duplicate" },
    undefined,
  ];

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
    factsMap: {},
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
    libs,
  };

  const expected = [
    "shared(string)",
    undefined,
    "alpha.unique()",
    "beta.unique()",
    undefined,
    "alpha.unique()",
    undefined,
    undefined,
  ];

  try {
    for (const resolveOnly of [false, true]) {
      const refs = resolveOnly ? [...references].reverse() : references;

      maps.factsMap["a.ts"] = {
        facts: refs.map((lib, index) => ({
          role: "call",
          name: "invoke",
          symbol: `a.ts//${index}/invoke/call`,
          line: index + 1,
          ...(lib ? { lib } : {}),
        })),
      };

      writeRepo(
        db,
        "app",
        maps,
        { root: "/app", at: "test" },
        resolveOnly
          ? { files: [], resolve: ["a.ts"], edges: [], exports: [], blame: [] }
          : undefined,
      );

      const snapshot = readRepo(db, "app");

      assert.ok(snapshot);

      const signatures = snapshot.factsMap["a.ts"]!.facts.map((fact) => {
        if (!fact.lib) return undefined;

        const card = snapshot.libs?.[fact.lib.i ?? -1];

        assert.ok(card);

        return card.signature;
      });

      assert.deepEqual(
        signatures,
        resolveOnly ? [...expected].reverse() : expected,
      );
    }
  }

  finally {
    db.close();
  }
});

it("сохраняет внешние ref/type/call без сигнатуры и выбранные перегрузки", () => {
  const db = openIndex(":memory:");

  const libs: LibCard[] = [
    { pkg: "external", name: "foo" },
    { pkg: "external", name: "foo", signature: "foo(number)" },
    { pkg: "external", name: "foo", signature: "foo(string)" },
    { pkg: "external", name: "foo" },
  ];

  const roles: Fact["role"][] = ["ref", "type", "call", "call", "call"];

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
    factsMap: {
      "a.ts": {
        facts: roles.map((role, index) => ({
          role,
          name: "foo",
          symbol: `a.ts//${index}/foo/${role}`,
          line: index + 1,
        })),
      },
    },
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
    libs,
  };

  try {
    const sequences = [
      [0, 0, 3, 1, 2],
      [3, 3, 0, 2, 1],
      [0, 0, 3, 1, 2],
    ];

    for (const [pass, indices] of sequences.entries()) {
      for (const [index, fact] of maps.factsMap["a.ts"]!.facts.entries()) {
        fact.lib = { pkg: "external", name: "foo", i: indices[index] };
      }

      writeRepo(
        db,
        "app",
        maps,
        { root: "/app", at: "test" },
        pass > 0
          ? { files: [], resolve: ["a.ts"], edges: [], exports: [], blame: [] }
          : undefined,
      );

      const snapshot = readRepo(db, "app");

      assert.ok(snapshot);
      assert.equal(snapshot.libs?.length, 3);

      assert.deepEqual(
        snapshot.factsMap["a.ts"]!.facts.map((fact) => {
          assert.equal(fact.origin, undefined);
          assert.ok(fact.lib);

          return { role: fact.role, card: snapshot.libs?.[fact.lib.i!] };
        }),
        roles.map((role, index) => ({ role, card: libs[indices[index]!] })),
      );

      assert.deepEqual(
        sqlFactsOfFile({ db, repo: "app" }, "a.ts").map((fact) => fact.lib),
        indices.map((index) => ({
          pkg: "external",
          name: "foo",
          i: index === 3 ? 0 : index,
        })),
      );

      assert.deepEqual(readLibs(db, "app"), [libs[0], libs[1], libs[2]]);
    }

    assert.throws(() => {
      db.prepare(
        "INSERT INTO lib (repo, pkg, name, signature) VALUES (?, ?, ?, ?)",
      ).run(
        "app",
        "external",
        "foo",
        null,
      );
    }, /UNIQUE/);

    for (const fact of maps.factsMap["a.ts"]!.facts) {
      fact.lib = { pkg: "external", name: "foo", i: 2 };
    }

    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "test" },
      { files: [], resolve: ["a.ts"], edges: [], exports: [], blame: [] },
    );

    assert.deepEqual(readLibs(db, "app"), [libs[2]]);

    assert.deepEqual(
      sqlFactsOfFile({ db, repo: "app" }, "a.ts").map((fact) => fact.lib),
      roles.map(() => ({ pkg: "external", name: "foo", i: 0 })),
    );
  }

  finally {
    db.close();
  }
});
