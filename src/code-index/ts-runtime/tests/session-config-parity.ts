import { parityFiles } from "./session-parity-fixture.ts";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { buildFileGraph } from "../../file-graph/build.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildFactsMap } from "../../fact-graph/builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`shares applicable configs between file edges and semantic origins (${extension})`, (test) => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "shared-project-config-"),
    );

    test.after(() => fs.rmSync(root, { recursive: true, force: true }));

    const files = parityFiles(extension);

    for (const [file, content] of Object.entries(files)) {
      const absolute = path.join(root, file);
      fs.mkdirSync(path.dirname(absolute), { recursive: true });
      fs.writeFileSync(absolute, content);
    }

    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const facts = buildFactsMap(fileMap);

    for (const [file, target] of [
      [`entry.${extension}`, undefined],
      [`external.${extension}`, `provider.${extension}`],
      [`nested/entry.${extension}`, `nested/provider.${extension}`],
      [`nested/excluded.${extension}`, undefined],
      [`inherited/entry.${extension}`, `base/provider.${extension}`],
    ] as const) {
      assert.equal(
        fileMap[file]!.out[0]?.to,
        target,
        `${file}: file edge`,
      );

      const call = facts[file]!.facts.find(
        (fact) => fact.role === "call" && fact.name === "pick",
      );

      assert.ok(call);

      assert.equal(
        call.origin?.file,
        target,
        `${file}: semantic origin`,
      );
    }
  });
}
