import type { TestContext } from "node:test";
import * as fs from "node:fs";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { fixtureRepos } from "./resolve-fixture.ts";

export function ambientFixture(test: TestContext, extension: string) {
  const directories = fixtureRepos(
    test,
    Object.fromEntries(
      ["left1", "left2", "right"].map((name) => {
        const side = name === "right" ? "right" : "left";

        return [
          name,
          {
            [`maker.${extension}`]: `export class Product { run() { return "${side}"; } }`,
            [`entry.${extension}`]: [
              '/// <reference types="custom" />',
              "export const result = makeSelected().run();",
              `make().${side}();`,
            ].join("\n"),
            ...(name === "right"
              ? {}
              : { [`padding.${extension}`]: "export const priority = 1;" }),
            "node_modules/@types/custom/package.json":
              '{"name":"@types/custom","types":"index.d.ts"}',
            "node_modules/@types/custom/index.d.ts": [
              `declare function makeSelected(): import("../../../maker.${extension}").Product;`,
              `declare function make(): { ${side}(): void };`,
            ].join("\n"),
          },
        ];
      }),
    ),
  );

  const snapshots = Object.entries(directories).map(([name, directory]) => {
    const root = fs.realpathSync(directory);

    return {
      name,
      path: root,
      fileMap: buildFileGraph(root, createJavascriptPack(root)).fileMap,
    };
  });

  return snapshots;
}
