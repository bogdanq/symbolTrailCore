/** События прогресса и профиля не управляют очередью или IPC исполнителей. */
import type { BuildFactsMapsOptions } from "../../fact-graph/builder/prepare.ts";
import { PoolProfile } from "./pool-profile.ts";
import type { ResolveProfile } from "./profile.ts";
import type {
  SemanticJob,
  SemanticResponse,
  SemanticResult,
} from "./protocol.ts";

export function createPoolProgress(
  jobs: readonly Pick<SemanticJob, "name">[],
  onTypes: BuildFactsMapsOptions["onTypes"],
  profile?: ResolveProfile,
) {
  const remaining = new Map<string, number>();
  const started = new Set<string>();
  const observation = profile ? new PoolProfile(profile) : undefined;

  for (const job of jobs)
    remaining.set(job.name, (remaining.get(job.name) ?? 0) + 1);

  return {
    observe(message: SemanticResponse, pid?: number): void {
      if (message.type === "types") {
        if (started.has(message.name)) return;

        started.add(message.name);
        onTypes?.(message.name, "start");

        return;
      }

      observation?.observe(message, pid);
    },

    complete(job: Pick<SemanticJob, "name">, result: SemanticResult): void {
      if (profile) profile.taskElapsedMs += result.elapsedMs;

      const left = (remaining.get(job.name) ?? 0) - 1;
      remaining.set(job.name, left);

      if (left === 0 && started.has(job.name)) onTypes?.(job.name, "end");
    },
  };
}
