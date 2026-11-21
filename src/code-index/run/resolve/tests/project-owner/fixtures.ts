import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";
import { buildRepoIndex } from "../../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { WarmSemanticPool } from "../../pool/warm-pool.ts";
import { withWarmSemanticPool } from "../../pool/warm-scope.ts";
import { WarmSlot } from "../../pool/warm-slot.ts";
import type { SemanticContext } from "../../protocol.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";

export function fixture(
  test: TestContext,
  repositories: Record<string, Record<string, string>>,
  sharedConfiguration: boolean,
) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ts-project-owner-"));

  const config = JSON.stringify({
    compilerOptions: {
      noLib: true,
      types: [],
      allowJs: true,
      module: "ESNext",
      moduleResolution: "Bundler",
    },
    include: ["**/*.ts", "**/*.js"],
  });

  if (sharedConfiguration)
    fs.writeFileSync(path.join(directory, "tsconfig.json"), config);

  const roots = Object.entries(repositories).map(([name, files]) => {
    const root = path.join(directory, name);
    fs.mkdirSync(root);

    if (!sharedConfiguration)
      fs.writeFileSync(path.join(root, "tsconfig.json"), config);

    for (const [file, text] of Object.entries(files))
      fs.writeFileSync(path.join(root, file), text);

    return { name, path: root, alias: name };
  });

  const pool = new WarmSemanticPool({
    jobs: 4,
    memoryBytes: 1024 * 1024 * 1024,
    retain: true,
  });

  test.after(async () => {
    await pool.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const snapshots = () => buildRepoIndex(roots, createJavascriptPack).snapshots;

  const run = () =>
    withWarmSemanticPool(pool, () =>
      buildFactsMapsInParallel(
        snapshots(),
        undefined,
        { jobs: 4, executor: "threads" },
      ),
    );

  return { directory, snapshots, pool, run };
}

export function observeContexts(test: TestContext): SemanticContext[] {
  const delivered: SemanticContext[] = [];
  const original = WarmSlot.prototype.channel;

  test.mock.method(
    WarmSlot.prototype,
    "channel",
    function (this: WarmSlot, ...args: Parameters<WarmSlot["channel"]>) {
      delivered.push(args[0]);

      return original.apply(this, args);
    },
  );

  return delivered;
}
