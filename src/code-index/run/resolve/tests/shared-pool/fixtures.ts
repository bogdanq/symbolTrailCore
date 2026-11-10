import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";
import { buildRepoIndex } from "../../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";

export function fixture(
  test: TestContext,
  repositories: Record<string, Record<string, string>>,
  compilerOptions: { noLib?: boolean } = {},
) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "shared-ts-pool-"));

  configureEnvironment(test, directory);

  const roots = Object.entries(repositories).map(([name, files]) => {
    const root = path.join(directory, name);
    fs.mkdirSync(root);

    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: `@shared/${name}` }),
    );

    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          allowJs: true,
          module: "ESNext",
          moduleResolution: "Bundler",
          target: "ESNext",
          ...compilerOptions,
        },
        include: ["*.js", "*.ts"],
      }),
    );

    for (const [file, source] of Object.entries(files)) {
      fs.writeFileSync(path.join(root, file), source);
    }

    return { name, path: root, alias: `@shared/${name}` };
  });

  const { snapshots } = buildRepoIndex(roots, createJavascriptPack);

  const paths = snapshots.flatMap((snapshot) => {
    const sources = Object.values(snapshot.fileMap).map((file) => file.absPath);

    const configuration = Object.entries(snapshot.configuration ?? {})
      .filter(
        ([file, stamp]) =>
          path.isAbsolute(file) &&
          stamp !== null &&
          /^[a-f0-9]{64}$/i.test(stamp),
      )
      .map(([file]) => file);

    return [...sources, ...configuration];
  });

  return { directory, snapshots, paths };
}

function configureEnvironment(test: TestContext, directory: string): void {
  const environment = new Map(
    [
      "FILEGRAPH_JOBS",
      "FILEGRAPH_PROFILE",
      "FILEGRAPH_TSC_EXECUTOR",
      "FILEGRAPH_TSC_SCHEDULE",
      "FILEGRAPH_TSC_FILES_PER_SESSION",
      "FILEGRAPH_PERSISTENT_TS",
    ].map((name) => [name, process.env[name]] as const),
  );

  for (const name of environment.keys()) delete process.env[name];

  process.env.FILEGRAPH_JOBS = "4";

  test.after(() => {
    for (const [name, value] of environment) {
      if (value === undefined) delete process.env[name];

      else process.env[name] = value;
    }

    test.mock.restoreAll();
    fs.rmSync(directory, { recursive: true, force: true });
  });
}
