/** Время repo измеряет готовность файлов очереди, время задач остаётся в профиле. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { emptyParsed, parseFilesInPool } from "./parse-pool.ts";
import type { WorkerJob, WorkerResult } from "./worker-protocol.ts";
import { timingFixture } from "./timing-fixture.ts";
import { assertTiming } from "./timing-assertions.ts";

it("измеряет время до готовности файлов репозитория без суммы параллельных задач", async (test) => {
  const { clock, pending, output } = timingFixture(test);

  const files: WorkerJob[] = [
    { repo: "app", fileId: "a.ts", absPath: "/fixture/app/a.ts" },
    { repo: "app", fileId: "b.ts", absPath: "/fixture/app/b.ts" },
    { repo: "lib", fileId: "a.ts", absPath: "/fixture/lib/a.ts" },
  ];

  const results = new Map<string, WorkerResult>(
    files.map((job) => [
      `${job.repo}/${job.fileId}`,
      { repo: job.repo, parsed: emptyParsed(job.fileId), elapsedMs: 0 },
    ]),
  );

  const spans = new Map<string, number>();
  const progress: [number, number][] = [];

  const parsing = parseFilesInPool(
    files,
    (done, total) => progress.push([done, total]),
    (repo, milliseconds) => spans.set(repo, milliseconds),
  );

  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual([...pending.keys()], ["app/a.ts", "app/b.ts"]);

  // Задачи app начинаются в 1020; освободившийся поток берёт lib в 1100.
  for (const completion of [
    { key: "app/b.ts", at: 1100, elapsedMs: 80 },
    { key: "lib/a.ts", at: 1150, elapsedMs: 50 },
    { key: "app/a.ts", at: 1350, elapsedMs: 330 },
  ]) {
    clock.now = completion.at;
    const result = results.get(completion.key)!;
    result.elapsedMs = completion.elapsedMs;
    pending.get(completion.key)!(result);
    await new Promise<void>((resolve) => setImmediate(resolve));

    if (completion.key === "app/b.ts")
      assert.deepEqual(
        [...pending.keys()],
        ["app/a.ts", "app/b.ts", "lib/a.ts"],
      );
  }

  const parsed = await parsing;

  assertTiming({ spans, progress, parsed, results, output });
});
