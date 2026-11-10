/** Публичные связи типов сохраняют порядок, группировку и пустое имя снимка. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../code-index/fact-graph";
import {
  openIndex,
  sqlTypeMemberDecls,
  sqlTypePassThroughParents,
  writeRepo,
  type RepoMaps,
} from "./store.ts";

const FILE = "types.ts";
const TARGET = "types.ts///Shape/type";
const FIRST = "types.ts///first/function";
const SECOND = "types.ts///second/function";

function mapsOf(facts: Fact[]): RepoMaps {
  return {
    fileMap: {
      [FILE]: {
        id: FILE,
        absPath: `/app/${FILE}`,
        out: [],
        in: [],
        exports: {},
      },
    },
    factsMap: { [FILE]: { facts } },
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

function typeRef(line: number, extra: Partial<Fact>): Fact {
  return {
    role: "type",
    name: "Shape",
    symbol: `${FILE}//${line}/Shape/type`,
    line,
    ...extra,
  };
}

it("читает членов пустого снимка и группирует resolved/unresolved родителей по первому факту", () => {
  const db = openIndex(":memory:");

  const member: Fact = {
    role: "decl",
    name: "value",
    symbol: "types.ts/Shape//value/property",
    parent: TARGET,
    line: 1,
  };

  try {
    writeRepo(
      db,
      "",
      mapsOf([
        member,
        typeRef(2, {
          name: "Alias",
          parent: FIRST,
          origin: { file: FILE, symbol: TARGET },
        }),
        typeRef(3, { parent: SECOND }),
        typeRef(4, { parent: FIRST }),
        typeRef(5, {
          parent: "unrelated",
          origin: { file: FILE, symbol: "other-type" },
        }),
        typeRef(6, { role: "ref", parent: "wrong-role" }),
        typeRef(7, {}),
      ]),
      { root: "/app", at: "test" },
    );

    writeRepo(
      db,
      "consumer",
      mapsOf([
        typeRef(1, {
          parent: FIRST,
          origin: { file: FILE, symbol: TARGET, repo: "" },
        }),
        typeRef(2, { parent: "wrong-home" }),
      ]),
      { root: "/consumer", at: "test" },
    );

    assert.deepEqual(
      sqlTypeMemberDecls(
        db,
        TARGET,
        "",
      ),
      [{ file: FILE, fact: member }],
    );

    assert.deepEqual(
      sqlTypePassThroughParents(
        db,
        TARGET,
        "Shape",
        "",
      ),
      [
        { repo: "", symbol: FIRST },
        { repo: "", symbol: SECOND },
        { repo: "consumer", symbol: FIRST },
      ],
    );
  }

  finally {
    db.close();
  }
});
