import type { RootSnapshot } from "../../file-graph/repo/model.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { openIndex } from "../../../sqlite/store.ts";
import { fileKey } from "../../ts-runtime/file-key.ts";
import { openSharedFiles } from "../../ts-runtime/shared-files.ts";
import { jobCap } from "../jobs/pool.ts";
import { parseFiles } from "../parse/parse-pool.ts";
import type { runIndex } from "../pipeline/index.ts";
import { publicationSources } from "../pipeline/source-snapshot.ts";
import { acquireSharedContext } from "../resolve/source-provider.ts";
import { budget, fixture, runTestCommand } from "./execution-fixture.ts";
import { createIndexExecution } from "./execution.ts";
import { SourceRegistry } from "./sources.ts";

it("shares the verified input bytes with parse, TS and publication and reads the physical source twice", async (test) => {
  const {
    request,
    source,
    snapshot,
    original,
    expected,
    changed,
    sourceReads,
  } = sharedByteFixture(test);

  const sources = new SourceRegistry();

  const pipeline: typeof runIndex = async (_roots, _world, options) => {
    fs.writeFileSync(source, changed);
    const parsed = await parseFiles([{ id: "source.ts", absPath: source }]);
    assert.equal(parsed.get("source.ts")?.contentHash, expected);

    const contextual = snapshot as RootSnapshot;

    (contextual.context ??= {}).parsed = parsed;

    const context = await acquireSharedContext({
      snapshots: [snapshot],
      declarations: { app: {} },
    });

    assert.ok(context.sharedFiles);

    assert.equal(
      openSharedFiles(context.sharedFiles).readFile(source),
      original,
    );

    const db = openIndex(path.join(request.cwd, "publication.sqlite"));

    try {
      const publication = publicationSources(
        snapshot,
        null,
        db,
      );

      assert.equal(
        publication.readSource(snapshot.fileMap["source.ts"]),
        original,
      );
    }

    finally {
      db.close();
    }

    fs.writeFileSync(source, original);
    assert.ok(options?.beforePublish);
    await options.beforePublish();
  };

  await runTestCommand(
    test,
    request,
    sources,
    pipeline,
  );

  assert.equal(sourceReads(), 2);
});

it("honors a smaller request budget without changing the command environment", async (test) => {
  const previous = process.env.FILEGRAPH_JOBS;
  process.env.FILEGRAPH_JOBS = "8";

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previous;
  });

  const { request } = fixture(test);
  request.environment.FILEGRAPH_JOBS = "1";
  let observed = 0;

  const pipeline: typeof runIndex = async () => {
    observed = jobCap();
    assert.equal(process.env.FILEGRAPH_JOBS, "8");
  };

  await createIndexExecution(
    new SourceRegistry(),
    budget,
    pipeline,
  )(
    request,
    new AbortController().signal,
    () => {},
  );

  assert.equal(observed, 1);
  assert.equal(jobCap(), 8);
});

function sharedByteFixture(test: TestContext) {
  const { request, source, snapshot } = fixture(test);
  const original = fs.readFileSync(source, "utf8");
  const expected = createHash("sha256").update(original).digest("hex");
  const changed = 'export const version = "B";';
  const readFile = fs.promises.readFile;
  const physical = fileKey(fs.realpathSync.native(source));
  let reads = 0;

  test.mock.method(
    fs.promises,
    "readFile",
    async (...args: Parameters<typeof readFile>) => {
      if (String(args[0]) === physical) reads += 1;

      return readFile(...args);
    },
  );

  return {
    request,
    source,
    snapshot,
    original,
    expected,
    changed,
    sourceReads: () => reads,
  };
}
