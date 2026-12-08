import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, writeRepo } from "../../../sqlite/store.ts";
import { runCardTool } from "../../dispatch.ts";
import { file } from "../../facts-query/fixtures.ts";
import {
  mapsOf,
  sqlIndex,
} from "../../facts-query/card/context/sql-fixture.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";

for (const kind of ["import", "reexport"] as const) {
  it(`does not resolve a cross-repository ${kind} to a local namesake`, async () => {
    const app = graphFromMaps(
      {
        "entry.js": file("entry.js", {
          out: [
            {
              to: "shared.js",
              repo: "lib",
              kind,
              specifiers: ["value"],
              line: 1,
            },
          ],
        }),
        "shared.js": file("shared.js", {
          out: [
            {
              to: "entry.js",
              kind: "import",
              specifiers: ["value"],
              line: 2,
            },
          ],
        }),
        "local.js": file("local.js", {
          out: [{ to: "local.js", kind: "import", specifiers: [], line: 3 }],
        }),
        "same-repo.js": file("same-repo.js", {
          out: [
            {
              to: "same-repo.js",
              repo: "app",
              kind: "import",
              specifiers: [],
              line: 4,
            },
          ],
        }),
      },
      {},
      { root: "/fixture/app" },
      { repo: "app" },
    );

    const lib = graphFromMaps(
      { "shared.js": file("shared.js") },
      {},
      { root: "/fixture/lib" },
      { repo: "lib" },
    );

    const index = indexFromMaps([app, lib], { root: "/fixture" });
    const db = openIndex(":memory:");

    try {
      for (const graph of [app, lib]) {
        writeRepo(
          db,
          graph.repo!,
          mapsOf(graph),
          { root: graph.meta.root, at: "repository-boundary" },
        );
      }

      const sql = sqlIndex(
        db,
        "/fixture",
        ["app", "lib"],
      );

      for (const source of [app, index, sql]) {
        const text = await runCardTool(
          source,
          "cycles",
          { queries: [{ repo: "app" }] },
        );

        assert.equal(
          text,
          "cycles 2\nrepo app\n local.js:3 → local.js\n\n same-repo.js:4 → same-repo.js",
        );

        assert.equal(
          await runCardTool(
            source,
            "cycles",
            { queries: [{ repo: "app", file: "shared.js" }] },
          ),
          "cycles 0",
        );
      }

      assert.equal(
        await runCardTool(
          index,
          "cycles",
          { queries: [{}] },
        ),
        "cycles 2\nrepo app\n local.js:3 → local.js\n\n same-repo.js:4 → same-repo.js",
      );
    }

    finally {
      db.close();
    }
  });
}
