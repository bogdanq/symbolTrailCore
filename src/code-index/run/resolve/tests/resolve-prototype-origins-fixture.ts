import type { TestContext } from "node:test";
import * as fs from "node:fs";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { fixtureRepos } from "./resolve-fixture.ts";

export function prototypeFixture(test: TestContext, extension: string) {
  const directories = fixtureRepos(test, {
    provider: {
      [`index.${extension}`]: [
        "export function create() { return new class { run() {} }; }",
        "export const probe = new Date();",
      ].join("\n"),
    },
    consumer: {
      [`entry.${extension}`]: [
        'import { create } from "library";',
        "export const result = create().run();",
      ].join("\n"),
    },
  });

  const snapshots = Object.entries(directories).map(([name, directory]) => {
    const root = fs.realpathSync(directory);

    return {
      name: name === "provider" ? "__proto__" : name,
      ...(name === "provider" ? { pkg: "library" } : {}),
      path: root,
      fileMap: buildFileGraph(root, createJavascriptPack(root)).fileMap,
    };
  });

  return { directories, snapshots };
}
