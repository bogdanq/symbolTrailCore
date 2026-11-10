/** Выполнение одного сценария и изоляция замеров в отдельном процессе Node. */
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { Session } from "node:inspector/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { caseName, type WorkerInput } from "./config.ts";

export async function worker(input: WorkerInput) {
  const { createWorkload } = await import("./workload.ts");

  const { measureWorkload } = await import("./measure.ts");

  const workload = createWorkload(input.spec);
  const session = input.instrument ? new Session() : undefined;

  try {
    if (session) {
      session.connect();
      await session.post("Profiler.enable");
      await session.post("Profiler.setSamplingInterval", { interval: 1000 });
      await session.post("Profiler.start");

      await session.post("HeapProfiler.startSampling", {
        samplingInterval: 32_768,
      });
    }

    const measurements = await measureWorkload(workload, {
      repeats: input.repeats,
      maxPages: input.maxPages,
      maxRssBytes: input.maxRssBytes,
    });

    if (session) {
      // Отчёт CPU снимается после heap, чтобы его объекты не попали в профиль памяти.
      const heap = await session.post("HeapProfiler.stopSampling");
      const cpu = await session.post("Profiler.stop");
      const base = path.join(input.output, caseName(input.spec));

      await writeFile(`${base}.cpuprofile`, JSON.stringify(cpu.profile));
      await writeFile(`${base}.heapprofile`, JSON.stringify(heap.profile));
    }

    return {
      spec: input.spec,
      sourceBytes: workload.sourceBytes,
      sourceChars: workload.sourceChars,
      instrumented: input.instrument,
      measurements,
    };
  }

  finally {
    session?.disconnect();
    workload.close();
  }
}

export function child(input: WorkerInput): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      process.execPath,
      [
        "--expose-gc",
        "--import",
        "tsx",
        fileURLToPath(new URL("./card-delivery.ts", import.meta.url)),
        "--worker",
        JSON.stringify(input),
      ],
      {
        cwd: fileURLToPath(new URL("../../", import.meta.url)),
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    proc.on("error", reject);

    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`${caseName(input.spec)}: exit ${code}\n${stderr}`));

        return;
      }

      try {
        const parsed: unknown = JSON.parse(stdout);

        resolve(parsed);
      }

      catch (error) {
        reject(error);
      }
    });
  });
}
