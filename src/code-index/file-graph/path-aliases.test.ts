import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import os from "os";
import path from "path";
import {
  loadPathAliases,
  mapAliasTargets,
  parseJsonc,
  resolutionConfigFiles,
} from "./path-aliases.ts";
import { buildFileGraph } from "./build.ts";
import { createJavascriptPack } from "../lang/index.ts";
import { withFixture } from "../../test/pipeline.ts";

for (const extension of ["js", "ts"]) {
  it(`resolves aliases in the importing file's nearest config (${extension})`, () => {
    const config = (target: string) =>
      JSON.stringify({
        compilerOptions: {
          allowJs: true,
          baseUrl: ".",
          paths: { "@value": [target] },
        },
      });

    withFixture(
      {
        "tsconfig.json": JSON.stringify({
          files: [],
          references: [
            { path: "./a/tsconfig.json" },
            { path: "./b/tsconfig.json" },
          ],
        }),
        "a/tsconfig.json": config(`./first.${extension}`),
        "b/tsconfig.json": config(`./second.${extension}`),
        "a/no-alias/tsconfig.json": '{"compilerOptions":{"allowJs":true}}',
        [`a/first.${extension}`]: "export const value = 1;",
        [`b/second.${extension}`]: "export const value = 2;",
        [`a/entry.${extension}`]: 'import { value } from "@value";',
        [`a/deep/entry.${extension}`]: 'import { value } from "@value";',
        [`b/entry.${extension}`]: 'import { value } from "@value";',
        [`root-entry.${extension}`]: 'import { value } from "@value";',
        [`a/no-alias/entry.${extension}`]: 'import { value } from "@value";',
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        for (const [file, target] of [
          [`a/entry.${extension}`, `a/first.${extension}`],
          [`a/deep/entry.${extension}`, `a/first.${extension}`],
          [`b/entry.${extension}`, `b/second.${extension}`],
        ] as const) {
          assert.equal(fileMap[file]!.out[0]?.to, target);
        }

        assert.deepEqual(fileMap[`root-entry.${extension}`]!.out, []);
        assert.deepEqual(fileMap[`a/no-alias/entry.${extension}`]!.out, []);

        const watched = resolutionConfigFiles(root);

        assert.ok(watched.includes(path.join(root, "tsconfig.json")));

        assert.ok(
          watched.includes(path.join(root, "a/no-alias/tsconfig.json")),
        );
      },
    );
  });
}

describe("mapAliasTargets", () => {
  const aliases = {
    baseUrl: "/proj",
    paths: {
      "@utils": ["src/utils.ts"],
      "@/*": ["src/*"],
    },
  };

  it("maps exact alias @utils", () => {
    assert.deepEqual(mapAliasTargets("@utils", aliases), [
      path.resolve("/proj", "src/utils.ts"),
    ]);
  });

  it("maps @/ prefix alias", () => {
    assert.deepEqual(mapAliasTargets("@/lib/foo", aliases), [
      path.resolve("/proj", "src/lib/foo"),
    ]);
  });

  it("leaves npm packages unmapped", () => {
    assert.deepEqual(mapAliasTargets("react", aliases), []);
  });

  it("falls back @/ to projectRoot when paths are empty", () => {
    assert.deepEqual(
      mapAliasTargets(
        "@/features/interview",
        {
          baseUrl: "/tmp/src",
          paths: {},
        },
        "/tmp/src",
      ),
      [
        path.join("/tmp/src", "features/interview"),
        path.join("/tmp/src", "src/features/interview"),
      ],
    );
  });

  it("also tries without src/ prefix when alias points into src", () => {
    const got = mapAliasTargets(
      "@/features/x",
      { baseUrl: "/tmp/app", paths: { "@/*": ["src/*"] } },
      "/tmp/app",
    );

    assert.deepEqual(got, [
      path.resolve("/tmp/app", "src/features/x"),
      path.resolve("/tmp/app", "features/x"),
    ]);
  });
});

describe("parseJsonc", () => {
  it("strips comments and trailing commas", () => {
    const json = parseJsonc(`{
      // paths
      "compilerOptions": {
        "paths": { "@/*": ["./src/*"] },
      }
    }`);

    assert.deepEqual(json, {
      compilerOptions: { paths: { "@/*": ["./src/*"] } },
    });
  });
});

describe("loadPathAliases", () => {
  it("without tsconfig uses src/* if src folder exists", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "alias-nosrc-"));
    fs.mkdirSync(path.join(root, "src"));
    const aliases = loadPathAliases(root);
    assert.deepEqual(aliases.paths["@/*"], ["src/*"]);

    assert.ok(
      mapAliasTargets(
        "@/features/interview",
        aliases,
        root,
      )[0].endsWith(
        path.join(
          "src",
          "features",
          "interview",
        ),
      ),
    );
  });

  it("reads paths from parent tsconfig, not from node_modules", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "alias-"));
    const src = path.join(root, "src");
    fs.mkdirSync(src);

    fs.mkdirSync(
      path.join(
        root,
        "node_modules",
        "pkg",
      ),
      { recursive: true },
    );

    fs.writeFileSync(
      path.join(
        root,
        "node_modules",
        "pkg",
        "tsconfig.json",
      ),
      JSON.stringify({ compilerOptions: { paths: { "@pkg/*": ["./*"] } } }),
    );

    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      `{
        "compilerOptions": {
          "paths": { "@/*": ["./src/*"] }
        }
      }`,
    );

    const aliases = loadPathAliases(src);
    assert.deepEqual(aliases.paths["@/*"], ["./src/*"]);
    assert.equal(aliases.baseUrl, root);
  });
});

it("observes unused named configs without loading their invalid contents", () => {
  withFixture(
    {
      "tsconfig.json": JSON.stringify({
        compilerOptions: { paths: { "@value": ["./provider.ts"] } },
      }),
      "tsconfig.app.json": "{broken",
      "jsconfig.json": "{broken",
      "entry.ts": 'import { value } from "@value";',
      "provider.ts": "export const value = 1;",
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      assert.equal(fileMap["entry.ts"]!.out[0]?.to, "provider.ts");

      assert.ok(
        resolutionConfigFiles(root).includes(
          path.join(root, "tsconfig.app.json"),
        ),
      );

      assert.ok(
        resolutionConfigFiles(root).includes(path.join(root, "jsconfig.json")),
      );

      fs.writeFileSync(path.join(root, "tsconfig.json"), "{broken");

      assert.throws(() => buildFileGraph(root, createJavascriptPack(root)));
      assert.throws(() => resolutionConfigFiles(root));
    },
  );
});
