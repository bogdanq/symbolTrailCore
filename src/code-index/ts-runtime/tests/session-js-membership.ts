import assert from "node:assert/strict";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { API } from "../sync.ts";
import { buildFileGraph } from "../../file-graph/build.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { buildFactsMap } from "../../fact-graph/builder/build.ts";

it("applies the effective allowJs default before project membership without overriding false", (test) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "effective-js-membership-"),
  );

  test.after(() => fs.rmSync(root, { recursive: true, force: true }));

  fs.writeFileSync(
    path.join(root, "entry.js"),
    'import { pick } from "@pick"; pick();',
  );

  fs.writeFileSync(path.join(root, "provider.js"), "export function pick() {}");

  fs.writeFileSync(
    path.join(root, "base.json"),
    '{"compilerOptions":{"allowJs":false}}',
  );

  const api = new API({ cwd: root });

  test.after(() => api.close());

  for (const [configuration, included] of [
    [{}, true],
    [{ compilerOptions: { allowJs: false } }, false],
    [{ extends: "./base.json" }, false],
  ] as const) {
    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        ...configuration,
        compilerOptions: {
          noLib: true,
          paths: { "@pick": ["./provider.js"] },
          ...("compilerOptions" in configuration
            ? configuration.compilerOptions
            : {}),
        },
      }),
    );

    const file = path.join(root, "entry.js");
    const snapshot = api.updateSnapshot({ openFiles: [file] });
    const project = snapshot.getDefaultProjectForFile(file)!;

    assert.equal(
      path.basename(project.configFileName),
      included ? "tsconfig.json" : "inferred.json",
    );

    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const facts = buildFactsMap(fileMap);

    const call = facts["entry.js"]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "pick",
    );

    assert.equal(
      fileMap["entry.js"]!.out[0]?.to,
      included ? "provider.js" : undefined,
    );

    assert.equal(call?.origin?.file, included ? "provider.js" : undefined);
    snapshot.dispose();
  }
});
