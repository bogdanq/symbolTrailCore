/** Общий бюджет асинхронных Git-команд одного процесса. */
import { jobCap, limitJobCount } from "../run/jobs/pool.ts";

const waiting = new Set<() => void>();
let occupied = 0;

export function gitJobCap(): number {
  const raw = process.env.FILEGRAPH_GIT_JOBS?.trim();

  if (!raw) return jobCap();

  const value = Number(raw);

  return limitJobCount(
    Number.isFinite(value) && value >= 1 ? Math.floor(value) : 1,
  );
}

function drain(): void {
  const capacity = gitJobCap();

  while (occupied < capacity) {
    const next = waiting.values().next().value;

    if (!next) return;

    waiting.delete(next);
    occupied += 1;
    next();
  }
}

/** Слот резервируется до пробуждения задачи и освобождается при любом исходе. */
export async function withGitJob<T>(run: () => Promise<T>): Promise<T> {
  await new Promise<void>((resolve) => {
    waiting.add(resolve);
    drain();
  });

  try {
    return await run();
  }

  finally {
    occupied -= 1;
    drain();
  }
}
