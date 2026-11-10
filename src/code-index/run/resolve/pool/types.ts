import type { createSemanticQueue } from "../job-queue.ts";
import type { createPoolProgress } from "../pool-progress.ts";
import type { ResolveProfile } from "../profile.ts";
import type {
  SemanticContext,
  SemanticJob,
  SemanticResult,
} from "../protocol.ts";
import type { SemanticTask } from "../task.ts";
import type { PayloadWindow } from "../payload-window.ts";

export type PoolExecution = {
  context: SemanticContext;
  jobs: readonly SemanticTask[];
  queue: ReturnType<typeof createSemanticQueue<SemanticTask>>;
  progress: ReturnType<typeof createPoolProgress>;
  profile?: ResolveProfile;
  materialize?: (task: SemanticTask) => SemanticJob;
  accept?: (task: SemanticTask, result: SemanticResult) => void;
  flow?: PayloadWindow;
};
