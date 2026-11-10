import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import { createSharedFiles } from "../../ts-runtime/shared-files.ts";
import { sharedSourcePlan } from "../resolve/shared-context.ts";
import { createIndexRequest } from "./client.ts";

export const BUDGET = { jobs: 1, memoryBytes: 256 * 1024 * 1024 };

export function fixture(test: TestContext) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "input-consistency-"),
  );

  test.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  return directory;
}

export function pathsConfiguration(target: string) {
  return JSON.stringify({
    compilerOptions: { baseUrl: ".", paths: { "@target": [target] } },
    include: ["**/*.js", "**/*.ts"],
  });
}

export function pathAliasFixture(
  test: TestContext,
  extension: string,
  inherited: boolean,
) {
  const root = fixture(test);
  const config = path.join(root, inherited ? "base.json" : "tsconfig.json");

  const encode = (target: string) => {
    const text = pathsConfiguration(target);

    return inherited
      ? Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")])
      : Buffer.from(text);
  };

  const original = encode(`a.${extension}`);
  fs.writeFileSync(config, original);

  if (inherited)
    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      '{"extends":"./base.json"}',
    );

  fs.writeFileSync(
    path.join(root, `app.${extension}`),
    'import { value } from "@target"; export const result = value;',
  );

  fs.writeFileSync(
    path.join(root, `a.${extension}`),
    'export const value = "A";',
  );

  fs.writeFileSync(
    path.join(root, `b.${extension}`),
    'export const value = "B";',
  );

  const request = createIndexRequest(
    [{ path: root, name: "app" }],
    "app",
    {
      cwd: root,
      blame: false,
      vectors: false,
    },
  );

  return { config, encode, original, request };
}

export function publicEntryFixture(test: TestContext, kind: string) {
  const root = fixture(test);
  const provider = path.join(root, "provider");
  const app = path.join(root, "app");
  fs.mkdirSync(provider);
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(provider, "a.ts"), 'export const value = "A";');
  fs.writeFileSync(path.join(provider, "b.ts"), 'export const value = "B";');
  const source = kind === "package" ? "@provider" : "remote/component";

  fs.writeFileSync(
    path.join(app, "app.ts"),
    `import { value } from "${source}"; export const result = value;`,
  );

  const config = path.join(
    provider,
    kind === "package" ? "package.json" : "rspack.config.js",
  );

  const configuration = (target: string) =>
    kind === "package"
      ? JSON.stringify({
          name: "@provider",
          exports: { ".": `./${target}.ts` },
        })
      : `new ModuleFederationPlugin({ name: "remote", exposes: { component: "./${target}.ts" } });`;

  const original = configuration("a");
  fs.writeFileSync(config, original);

  const request = createIndexRequest(
    [
      { path: provider, name: "provider" },
      { path: app, name: "app" },
    ],
    "app",
    { cwd: root, blame: false, vectors: false },
  );

  return { config, source, configuration, original, request };
}

export function workerPackageFixture(test: TestContext) {
  const root = fixture(test);
  const provider = path.join(root, "provider");
  const app = path.join(root, "app");
  fs.mkdirSync(provider);
  fs.mkdirSync(app);

  for (const directory of [provider, app]) {
    fs.writeFileSync(
      path.join(directory, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          noLib: true,
          module: "ESNext",
          moduleResolution: "Bundler",
        },
        include: ["*.ts"],
      }),
    );
  }

  const packageFile = path.join(provider, "package.json");

  const packageJson = (target: string) =>
    JSON.stringify({ name: "@p/provider", exports: { ".": `./${target}.ts` } });

  fs.writeFileSync(packageFile, packageJson("a"));

  fs.writeFileSync(
    path.join(provider, "a.ts"),
    'export function make() { return { precise() { return "A"; } }; }',
  );

  fs.writeFileSync(
    path.join(provider, "b.ts"),
    'export function make() { return { precise() { return "B"; } }; }',
  );

  fs.writeFileSync(
    path.join(app, "app.ts"),
    'import { make } from "@p/provider"; export const result = make().precise();',
  );

  const { snapshots } = buildRepoIndex(
    [
      { name: "provider", path: provider },
      { name: "app", path: app },
    ],
    createJavascriptPack,
  );

  const shared = createSharedFiles(
    sharedSourcePlan({ snapshots, declarations: {} }).files,
  );

  return { packageFile, packageJson, snapshots, shared };
}
