import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/** Приостанавливает готовую публикацию перед открытием writer в изолированной копии исходников. */
export function installPipelineBarrier(
  host: string,
  hold: string,
  message: string,
): void {
  const marker = "    db = openIndexDb(dbPath, options.writeLifecycle);";

  const pipeline = path.join(host, "src/code-index/run/pipeline/publish.ts");

  const source = fs.readFileSync(pipeline, "utf8");

  assert.equal(
    source.split(marker).length - 1,
    1,
    "expected one commit barrier in publish.ts",
  );

  fs.writeFileSync(
    pipeline,
    source.replace(
      marker,
      `    const pipelineBarrierFs = await import("node:fs");

    if (pipelineBarrierFs.existsSync(${JSON.stringify(hold)})) {
      console.error(${JSON.stringify(message)});

      while (pipelineBarrierFs.existsSync(${JSON.stringify(hold)})) {
        await new Promise(resolve => setTimeout(resolve, 20));
      }
    }

${marker}`,
    ),
  );
}
