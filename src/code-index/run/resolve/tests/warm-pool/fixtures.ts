import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";
import type { BuildFactsMapsOptions } from "../../../../fact-graph/builder/prepare.ts";
import type { RootSnapshot } from "../../../../file-graph/repo/repo-index.ts";
import { buildRepoIndex } from "../../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { SourceRegistry } from "../../../service/sources.ts";
import { WarmSemanticPool } from "../../pool/warm-pool.ts";
import { withWarmSemanticPool } from "../../pool/warm-scope.ts";
import { planSemanticProjects } from "../../project-plan.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import { withSourceProvider } from "../../source-provider.ts";

export const MEMORY = 1024 * 1024 * 1024;

export function projectOwner(snapshots: RootSnapshot[], name: string): string {
  const snapshot = snapshots.find((root) => root.name === name)!;
  const fileId = Object.keys(snapshot.fileMap)[0]!;

  return planSemanticProjects(
    { snapshots, declarations: {} },
    snapshots,
    [{ seq: 0, name, fileId, facts: [], imports: new Map(), libs: [] }],
  ).jobs[0]!.owner!;
}

export function fixture(test: TestContext, names = ["first", "second"]) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "warm-ts-"));
  configureEnvironment(test, directory);

  const roots = names.map((name) => {
    const root = path.join(directory, name);
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, "helper.ts"), "export const value = 1;\n");

    fs.writeFileSync(
      path.join(root, "index.ts"),
      'import { value } from "./helper";\nexport function make() { return { precise() { return value; } }; }\nmake().precise();',
    );

    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          noLib: true,
          types: [],
          target: "ESNext",
          module: "ESNext",
          moduleResolution: "Bundler",
        },
        include: ["*.ts"],
      }),
    );

    return { name, path: root };
  });

  const sources = new SourceRegistry(16 * 1024 * 1024);

  const snapshots = () => buildRepoIndex(roots, createJavascriptPack).snapshots;

  const pool = (
    options: Partial<ConstructorParameters<typeof WarmSemanticPool>[0]> = {},
  ) => {
    const owner = new WarmSemanticPool({
      jobs: 4,
      memoryBytes: MEMORY,
      retain: true,
      ...options,
      retainedSources: () => sources.retainedSnapshots(),
      trimSources: () => sources.clear(),
    });

    test.after(() => owner.close());

    return owner;
  };

  const run = (owner: WarmSemanticPool, options?: BuildFactsMapsOptions) =>
    withSourceProvider(
      async (plan) => sources.get(plan),
      () =>
        withWarmSemanticPool(owner, () =>
          buildFactsMapsInParallel(
            snapshots(),
            options,
            { jobs: 4, executor: "threads" },
          ),
        ),
    );

  return { directory, roots, sources, snapshots, pool, run };
}

function configureEnvironment(test: TestContext, directory: string): void {
  const previous = process.env.FILEGRAPH_JOBS;
  const persistent = process.env.FILEGRAPH_PERSISTENT_TS;
  process.env.FILEGRAPH_JOBS = "4";
  process.env.FILEGRAPH_PERSISTENT_TS = "1";

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previous;

    if (persistent === undefined) delete process.env.FILEGRAPH_PERSISTENT_TS;

    else process.env.FILEGRAPH_PERSISTENT_TS = persistent;

    fs.rmSync(directory, { recursive: true, force: true });
  });
}
