import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { pathToFileURL } from "node:url";
import { withFixture } from "../src/test/pipeline.ts";

const argsUrl = pathToFileURL(path.resolve("src/cli/args.ts")).href;
const loader = path.resolve("node_modules/tsx/dist/loader.mjs");

function collectAt(root: string, envRoot?: string): unknown {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.startsWith("FILEGRAPH_"),
    ),
  );

  const output = execFileSync(
    process.execPath,
    [
      "--import",
      loader,
      "--input-type=module",
      "--eval",
      `import { collectRun } from ${JSON.stringify(argsUrl)}; console.log(JSON.stringify(collectRun()));`,
    ],
    {
      cwd: root,
      env: { ...env, FILEGRAPH_ROOT: envRoot },
      encoding: "utf8",
    },
  );

  return JSON.parse(output);
}

for (const envRoot of [undefined, "", "   "]) {
  it(`uses the current directory without a catalog or explicit root (${JSON.stringify(envRoot)})`, () => {
    withFixture({}, (root) => {
      const world = path.basename(root);

      assert.deepEqual(collectAt(root, envRoot), {
        world,
        roots: [{ path: realpathSync(root), name: world }],
      });
    });
  });
}

it("preserves an explicit environment root", () => {
  withFixture({}, (root) => {
    assert.deepEqual(collectAt(root, " ./code "), {
      world: "code",
      roots: [{ path: path.join(realpathSync(root), "code"), name: "code" }],
    });
  });
});

it("prefers the active catalog over the fallback root", () => {
  withFixture(
    {
      ".SymbolTrail/index-roots.json": JSON.stringify({
        active: "app",
        db: [
          {
            root: "app",
            roots: [
              {
                name: "app",
                path: "./code",
                alias: "core",
                sourceRoot: "src",
                exposes: { component: "./src/index" },
              },
            ],
          },
        ],
      }),
    },
    (root) => {
      assert.deepEqual(collectAt(root, "./ignored"), {
        world: "app",
        roots: [
          {
            path: path.join(realpathSync(root), "code"),
            name: "app",
            alias: "core",
            sourceRoot: "src",
            exposes: { component: "./src/index" },
          },
        ],
      });
    },
  );
});

for (const scenario of [
  { flags: [], blame: false, vectors: false },
  { flags: ["--blame"], blame: true, vectors: false },
  { flags: ["--vectors"], blame: false, vectors: true },
  { flags: ["--blame", "--vectors"], blame: true, vectors: true },
]) {
  it(`recognizes opt-in CLI options without consuming roots (${scenario.flags.join(" ") || "defaults"})`, () => {
    withFixture({}, (root) => {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          ([name]) => !name.startsWith("FILEGRAPH_"),
        ),
      );

      const script = [
        `import { collectRun, wantBlame, wantVectors } from ${JSON.stringify(argsUrl)};`,
        'process.argv.splice(1, 0, "cli-options");',
        "console.log(JSON.stringify({ run: collectRun(), blame: wantBlame(), vectors: wantVectors() }));",
      ].join("\n");

      const output = execFileSync(
        process.execPath,
        [
          "--import",
          loader,
          "--input-type=module",
          "--eval",
          script,
          "--",
          ...scenario.flags,
          "./code",
        ],
        { cwd: root, env, encoding: "utf8" },
      );

      assert.deepEqual(JSON.parse(output), {
        run: {
          world: "code",
          roots: [
            { name: "code", path: path.join(realpathSync(root), "code") },
          ],
        },
        blame: scenario.blame,
        vectors: scenario.vectors,
      });
    });
  });
}
