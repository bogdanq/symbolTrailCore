import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { it } from "node:test";
import {
  openIndex,
  writeRepo,
  type RepoMaps,
} from "../../../src/sqlite/store.ts";
import type { GraphPage } from "../src/api/graph/types.ts";
import { slicesMiddleware } from "./slices.ts";
import { repoRoot } from "./sql-util.ts";

it("compresses large graph responses without changing their contents or ignoring q=0", async () => {
  const dir = fs.mkdtempSync(
    path.join(repoRoot, ".SymbolTrail/db/test-graph-http-"),
  );

  const db = openIndex(path.join(dir, "index.sqlite"));

  const files = Array.from(
    { length: 800 },
    (_, index) => `src/feature/file-${index}.ts`,
  );

  const maps: RepoMaps = {
    fileMap: Object.fromEntries(
      files.map((id) => [
        id,
        {
          id,
          absPath: `/app/${id}`,
          in: [],
          out: [],
          exports: {},
        },
      ]),
    ),
    factsMap: {},
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };

  const server = createServer((req, res) =>
    slicesMiddleware(
      req,
      res,
      () => res.writeHead(404).end(),
    ),
  );

  try {
    writeRepo(
      db,
      "app",
      maps,
      { root: "/app", at: "test", configuration: {} },
    );

    await new Promise<void>((resolve) =>
      server.listen(
        0,
        "127.0.0.1",
        resolve,
      ),
    );

    const address = server.address();
    assert.ok(address && typeof address === "object");
    const url = `http://127.0.0.1:${address.port}/api/w/${path.basename(dir)}/graph?kind=world-files`;

    const plain = await fetch(url, {
      headers: { "Accept-Encoding": "identity" },
    });

    assert.equal(plain.status, 200);
    assert.equal(plain.headers.get("content-encoding"), null);
    const expected = (await plain.json()) as GraphPage;
    assert.equal(expected.totalNodes, files.length);

    for (const encoding of ["gzip", "br, gzip;q=0.5", "*"]) {
      const response = await fetch(url, {
        headers: { "Accept-Encoding": encoding },
      });

      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-encoding"), "gzip");
      assert.equal(response.headers.get("vary"), "Accept-Encoding");
      assert.deepEqual(await response.json(), expected);
    }

    for (const encoding of ["gzip;q=0", "gzip;q=0, *;q=1", "br"]) {
      const response = await fetch(url, {
        headers: { "Accept-Encoding": encoding },
      });

      assert.equal(response.headers.get("content-encoding"), null);
      assert.deepEqual(await response.json(), expected);
    }
  }

  finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
