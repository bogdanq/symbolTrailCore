import type { IndexRequest, ServiceBudget } from "./types.ts";

export function requestJobs(
  request: IndexRequest,
  budget: ServiceBudget,
): number {
  const requested = request.environment.FILEGRAPH_JOBS?.trim();
  const count = requested ? Number(requested) : budget.jobs;

  return Math.min(
    budget.jobs,
    Number.isFinite(count) && count >= 1 ? Math.floor(count) : 1,
  );
}

export function validatedServiceBudget(budget: ServiceBudget): ServiceBudget {
  const { jobs, memoryBytes } = budget;

  if (!Number.isSafeInteger(jobs) || jobs < 1)
    throw new RangeError("Index service jobs must be a positive integer");

  if (!Number.isSafeInteger(memoryBytes) || memoryBytes < 1)
    throw new RangeError("Index service memory budget must be positive");

  return { jobs, memoryBytes };
}
