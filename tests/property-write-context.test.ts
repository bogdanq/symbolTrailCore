import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildRepoIndex } from "../src/code-index/file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../src/code-index/lang/index.ts";
import { buildFactsMaps } from "../src/code-index/fact-graph/index.ts";
import { buildFactsMapsInParallel } from "../src/code-index/run/resolve/resolve.ts";

for (const extension of ["js", "ts"]) {
  it(`retains cross-file property writes with one and two semantic workers (${extension})`, async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "property-writes-"));
    const previousJobs = process.env.FILEGRAPH_JOBS;
    process.env.FILEGRAPH_JOBS = "2";

    t.after(() => {
      fs.rmSync(root, { recursive: true, force: true });

      if (previousJobs === undefined) delete process.env.FILEGRAPH_JOBS;

      else process.env.FILEGRAPH_JOBS = previousJobs;
    });

    const files = {
      [`a.${extension}`]: `export function first() {}
export function second() {}
export const obj = { run: first };`,
      [`b.${extension}`]: `import { obj, second } from "./a.${extension}";
obj.run = second;`,
      [`c.${extension}`]: `import { obj } from "./a.${extension}";
obj.run();`,
    };

    for (const [file, source] of Object.entries(files)) {
      fs.writeFileSync(path.join(root, file), source);
    }

    const { snapshots } = buildRepoIndex(
      [{ name: "app", path: root }],
      createJavascriptPack,
    );

    const serial = buildFactsMaps(snapshots);

    const property = serial.app![`a.${extension}`]!.facts.find(
      (fact) =>
        fact.role === "decl" &&
        fact.name === "run" &&
        fact.declKind === "variable",
    );

    const call = serial.app![`c.${extension}`]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "run",
    );

    assert.ok(property);
    assert.ok(call);

    assert.deepEqual(call.origin, {
      file: `a.${extension}`,
      symbol: property.symbol,
    });

    assert.equal(call.originResolution?.target, "binding");

    for (const jobs of [1, 2]) {
      const parallel = await buildFactsMapsInParallel(
        snapshots,
        undefined,
        { jobs, schedule: "files" },
      );

      assert.deepEqual(
        parallel,
        serial,
        `property writes were lost with ${jobs} semantic workers`,
      );
    }
  });
}
