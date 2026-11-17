import { it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { buildSnapshotWork } from "../src/code-index/run/snapshot/run.ts";
import { openIndex, writeRepo } from "../src/sqlite/store.ts";

it("snapshot workers recompute unchanged source facts after an alias-config change", async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "watch-resolution-"));
  const root = path.join(temporary, "app");
  const dbPath = path.join(temporary, "index.sqlite");
  fs.mkdirSync(root);

  fs.writeFileSync(
    path.join(root, "a.js"),
    "export function foo() { return 1; }\n",
  );

  fs.writeFileSync(
    path.join(root, "x.js"),
    "export function foo() { return 2; }\n",
  );

  fs.writeFileSync(
    path.join(root, "b.js"),
    "import { foo } from '@target';\nexport const value = foo();\n",
  );

  function alias(file: string) {
    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { paths: { "@target": [file] } },
      }),
    );
  }

  try {
    alias("a.js");
    const initial = await buildSnapshotWork({ path: root, name: "fixture" });
    const db = openIndex(dbPath);

    try {
      writeRepo(
        db,
        "fixture",
        {
          fileMap: initial.fileMap,
          syntax: initial.syntax,
          factsMap: initial.factsMap,
          ...initial.git,
          chunkMap: { chunks: [] },
        },
        { root, at: new Date().toISOString() },
      );
    }

    finally {
      db.close();
    }

    assert.equal(
      initial.factsMap["b.js"]?.facts.find((fact) => fact.role === "call")
        ?.origin?.file,
      "a.js",
    );

    alias("x.js");
    let parsed = -1;

    const next = await buildSnapshotWork({
      path: root,
      name: "fixture",
      dbPath,
      onParse: (_done, total) => {
        parsed = total;
      },
    });

    assert.equal(
      parsed,
      0,
      "an alias change must reuse unchanged syntax",
    );

    assert.deepEqual(next.plan?.files, []);
    assert.deepEqual(next.plan?.resolve, ["a.js", "b.js", "x.js"]);

    assert.equal(
      next.factsMap["b.js"]?.facts.find((fact) => fact.role === "call")?.origin
        ?.file,
      "x.js",
    );
  }

  finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
