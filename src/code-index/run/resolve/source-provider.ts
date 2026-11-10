/** Область выполнения получает общий снимок у своего координатора. */
import { AsyncLocalStorage } from "node:async_hooks";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type {
  SharedFiles,
  SharedSourcePlan,
} from "../../ts-runtime/shared-files.ts";
import type { SemanticContext } from "./protocol.ts";
import {
  sharedContext,
  sharedSourcePlan,
  validateSharedSourcePlan,
} from "./shared-context.ts";

export type SharedSourceProvider = (
  plan: SharedSourcePlan,
) => Promise<SharedFiles>;

const providers = new AsyncLocalStorage<SharedSourceProvider>();

export function hasSourceProvider(): boolean {
  return providers.getStore() !== undefined;
}

export function withSourceProvider<T>(
  provider: SharedSourceProvider,
  action: () => Promise<T>,
): Promise<T> {
  return providers.run(provider, action);
}

export async function acquireSharedContext(
  context: SemanticContext,
  snapshots: readonly RootSnapshot[] = context.snapshots,
): Promise<SemanticContext> {
  if (context.sharedFiles) return context;

  const provider = providers.getStore();

  if (!provider) return sharedContext(context, snapshots);

  const plan = sharedSourcePlan(context, snapshots);
  const sharedFiles = await provider(plan);
  validateSharedSourcePlan(plan, sharedFiles);

  return { ...context, sharedFiles };
}
