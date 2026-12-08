/** Число SQL-чтений, паритет карт и смена опубликованного снимка context. */
import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import {
  openIndex,
  openIndexRead,
  readPublication,
  withReadTransaction,
  writeRepo,
} from "../../../../sqlite/store";
import { runCardTool as deliverCardTool } from "../../../dispatch";
import { collectDelivery as runCardTool } from "../../../context-delivery-fixture";
import { parseMcpCall } from "../../../cli/parse-call";
import { graphFromMaps } from "../../../load";
import { setCardLimits } from "../shared/limits";
import { withFiles } from "../fixture";
import { aliasGraph, mapsOf, sqlIndex, observeReads } from "./sql-fixture";

it("reads hundreds of bindings in bounded batches with identical maps/SQL pages", () =>
  withFiles({}, async (root) => {
    // Больше одного SQL-пакета; незаполненные binding тоже остаются допустимыми.
    const graph = aliasGraph(root, 260);
    const db = openIndex(path.join(root, "index.sqlite"));

    try {
      writeRepo(
        db,
        "app",
        mapsOf(graph),
        { root, at: "one" },
      );

      const index = sqlIndex(db, root);
      graph.meta.version = index.meta.version;
      const reads = observeReads(db);

      for (const more of [undefined, "all"]) {
        const query = { file: "a.js", symbol: "foo", more };
        const args = { queries: [query] };
        const before = reads.count();

        const part = await deliverCardTool(
          index,
          "context",
          args,
        );

        assert.ok(part.length <= 16_000);

        assert.ok(
          reads.count() - before <= 50,
          `${reads.count() - before} SQL executions`,
        );

        const actual = await runCardTool(
          index,
          "context",
          args,
        );

        const expected = await runCardTool(
          graph,
          "context",
          args,
        );

        assert.equal(actual, expected);
        assert.match(actual, /^incoming 520 files=\d+$/m);

        if (more === "all") {
          assert.doesNotMatch(actual, /^selection\b/m);
          assert.doesNotMatch(actual, /^page /m);
        }

        else assert.match(actual, /^selection 0\+24\/520 partial$/m);
      }

      setCardLimits(index, { CONTEXT_LIST: 80 });
      setCardLimits(graph, { CONTEXT_LIST: 80 });

      const first = await runCardTool(
        index,
        "context",
        {
          queries: [{ file: "a.js", symbol: "foo" }],
        },
      );

      const line = first.split("\n").find((row) => row.startsWith("page "));

      assert.ok(line);

      const next = parseMcpCall(line.slice(5));

      assert.ok(!("error" in next));

      const actual = await runCardTool(
        index,
        next.tool,
        next.args,
      );

      const expected = await runCardTool(
        graph,
        next.tool,
        next.args,
      );

      assert.equal(actual, expected);
      assert.match(actual, /^selection 80\+80\/520 partial$/m);

      const plans = [...reads.plans.values()].flat();

      assert.ok(plans.some((plan) => plan.includes("fact_origin")));
      assert.ok(plans.some((plan) => plan.includes("fact_binding")));

      assert.ok(
        !plans.some((plan) => /SCAN f\b|AUTOMATIC/.test(plan)),
        plans.join("\n"),
      );
    }

    finally {
      db.close();
    }
  }));

it("invalidates cached models after resolution-only commits and preserves a concurrent read snapshot", () =>
  withFiles({}, async (root) => {
    const graph = aliasGraph(root, 4);
    const file = path.join(root, "index.sqlite");
    const writer = openIndex(file);

    writeRepo(
      writer,
      "app",
      mapsOf(graph),
      { root, at: "one" },
    );

    const reader = openIndexRead(file);

    try {
      const index = sqlIndex(reader, root);
      const args = { queries: [{ file: "a.js", symbol: "foo", more: "all" }] };

      const first = await runCardTool(
        index,
        "context",
        args,
      );

      const revision = index.meta.version;

      const identities = writer
        .prepare("SELECT id FROM fact ORDER BY id")
        .all();

      const updated = structuredClone(mapsOf(graph));

      const other = updated.factsMap["a.js"]!.facts.find(
        (fact) => fact.role === "decl" && fact.name === "other",
      )!;

      for (const fact of updated.factsMap["b.js"]!.facts) {
        if (fact.origin) fact.origin = { file: "a.js", symbol: other.symbol };
      }

      await withReadTransaction(reader, async () => {
        assert.equal(readPublication(reader), revision);

        writeRepo(
          writer,
          "app",
          updated,
          { root, at: "two" },
          {
            files: [],
            resolve: ["b.js"],
            edges: [],
            exports: [],
            blame: [],
          },
        );

        assert.equal(readPublication(reader), revision);

        assert.equal(
          await runCardTool(
            index,
            "context",
            args,
          ),
          first,
        );
      });

      assert.deepEqual(
        writer.prepare("SELECT id FROM fact ORDER BY id").all(),
        identities,
      );

      index.meta.version = readPublication(reader);
      assert.notEqual(index.meta.version, revision);

      assert.match(
        await runCardTool(
          index,
          "context",
          args,
        ),
        /^incoming 0 files=\d+$/m,
      );

      const otherArgs = { queries: [{ file: "a.js", symbol: "other" }] };

      const actual = await runCardTool(
        index,
        "context",
        otherArgs,
      );

      const expected = await runCardTool(
        graphFromMaps(
          graph.fileMap,
          updated.factsMap,
          {
            ...graph.meta,
            version: index.meta.version,
          },
        ),
        "context",
        otherArgs,
      );

      assert.equal(actual, expected);
      assert.match(actual, /^incoming \d+ files=\d+$/m);

      delete updated.fileMap["b.js"];
      delete updated.factsMap["b.js"];

      writeRepo(
        writer,
        "app",
        updated,
        { root, at: "three" },
        { files: [], edges: [], exports: [], blame: [] },
      );

      index.meta.version = readPublication(reader);

      assert.match(
        await runCardTool(
          index,
          "context",
          otherArgs,
        ),
        /^incoming 0 files=\d+$/m,
      );
    }

    finally {
      reader.close();
      writer.close();
    }
  }));
