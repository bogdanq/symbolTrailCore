/** Точные адреса и обновление связей типов в SQL-карточках context. */
import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import {
  openIndex,
  readPublication,
  writeRepo,
} from "../../../../sqlite/store";
import { runCardTool } from "../../../dispatch";
import { indexFromMaps } from "../../../load";
import { decl, fact, project, withFiles } from "../fixture";
import { mapsOf, sqlIndex } from "./sql-fixture";

it("keeps cross-repository type consumers separate from identical paths and symbols", () =>
  withFiles({}, async (root) => {
    const type = decl(
      "a.js",
      "T",
      1,
      { declKind: "type" },
    );

    const make = decl(
      "b.js",
      "make",
      1,
    );

    const library = { ...project({ "a.js": [type] }, root), repo: "lib" };

    const consumer = (repo: string) => ({
      ...project(
        {
          "a.js": [type],
          "b.js": [
            make,
            fact(
              "b.js",
              "type",
              "T",
              1,
              {
                parent: make.symbol,
                origin: {
                  file: "a.js",
                  symbol: type.symbol,
                  repo: repo === "app" ? "lib" : repo,
                },
              },
            ),
          ],
          "use.js": [
            fact(
              "use.js",
              "call",
              "make",
              1,
              {
                origin: { file: "b.js", symbol: make.symbol },
              },
            ),
          ],
        },
        root,
      ),
      repo,
    });

    const graphs = [library, consumer("app"), consumer("decoy")];
    const db = openIndex(path.join(root, "index.sqlite"));

    try {
      for (const graph of graphs)
        writeRepo(
          db,
          graph.repo,
          mapsOf(graph),
          { root, at: "one" },
        );

      const index = sqlIndex(
        db,
        root,
        graphs.map((graph) => graph.repo),
      );

      const maps = indexFromMaps(graphs, index.meta);
      const args = { queries: [{ file: "a.js", symbol: "T", repo: "lib" }] };

      const actual = await runCardTool(
        index,
        "context",
        args,
      );

      assert.equal(
        actual,
        await runCardTool(
          maps,
          "context",
          args,
        ),
      );

      assert.match(actual, /use\.js:\d+(?::\d+)? call make/);
      assert.match(actual, /app/);
      assert.match(actual, /use\.js/);
      assert.doesNotMatch(actual, /decoy/);
    }

    finally {
      db.close();
    }
  }));

it("updates unresolved type lookup after resolution-only changes without rewriting facts", () =>
  withFiles({}, async (root) => {
    const type = decl(
      "a.js",
      "T",
      1,
      { declKind: "type" },
    );

    const other = decl(
      "a.js",
      "Other",
      2,
      { declKind: "type" },
    );

    const make = decl(
      "b.js",
      "make",
      1,
    );

    const graph = project(
      {
        "a.js": [type, other],
        "b.js": [
          make,
          fact(
            "b.js",
            "type",
            "T",
            1,
            { parent: make.symbol },
          ),
        ],
        "use.js": [
          fact(
            "use.js",
            "call",
            "make",
            1,
            { origin: { file: "b.js", symbol: make.symbol } },
          ),
        ],
      },
      root,
    );

    const db = openIndex(path.join(root, "index.sqlite"));

    try {
      const maps = mapsOf(graph);

      writeRepo(
        db,
        "app",
        maps,
        { root, at: "one" },
      );

      const index = sqlIndex(db, root);
      const args = { queries: [{ file: "a.js", symbol: "T" }] };

      const before = await runCardTool(
        index,
        "context",
        args,
      );

      const identities = db.prepare("SELECT id FROM fact ORDER BY id").all();

      assert.match(before, /use\.js:\d+(?::\d+)? call make/);

      maps.factsMap["b.js"]!.facts[1]!.origin = {
        file: "a.js",
        symbol: other.symbol,
      };

      writeRepo(
        db,
        "app",
        maps,
        { root, at: "two" },
        {
          files: [],
          resolve: ["b.js"],
          edges: [],
          exports: [],
          blame: [],
        },
      );

      index.meta.version = readPublication(db);

      assert.deepEqual(
        db.prepare("SELECT id FROM fact ORDER BY id").all(),
        identities,
      );

      assert.match(
        await runCardTool(
          index,
          "context",
          args,
        ),
        /^incoming 0 files=0$/m,
      );

      const after = await runCardTool(
        index,
        "context",
        { queries: [{ file: "a.js", symbol: "Other" }] },
      );

      assert.match(after, /use\.js:\d+(?::\d+)? call make/);
      assert.match(after, /use\.js/);
    }

    finally {
      db.close();
    }
  }));
