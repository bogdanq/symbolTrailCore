/** Сохраняет первичную ошибку и пытается освободить каждый принадлежащий запуску ресурс. */
type Cleanup = () => void | Promise<void>;

function failureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class ExecutionCleanupError extends Error {
  readonly errors: readonly unknown[];
  readonly cause: unknown;

  constructor(errors: readonly unknown[]) {
    super(
      `Index execution cleanup failed: ${errors.map(failureMessage).join("; ")}`,
    );

    this.name = "ExecutionCleanupError";
    this.errors = [...errors];
    this.cause = errors[0];
  }
}

export async function withExecutionCleanup(
  execute: () => Promise<void>,
  cleanups: readonly Cleanup[],
): Promise<void> {
  const errors: unknown[] = [];

  try {
    await execute();
  }

  catch (error) {
    errors.push(error);
  }

  for (const cleanup of cleanups) {
    try {
      await cleanup();
    }

    catch (error) {
      errors.push(error);
    }
  }

  if (errors.length === 1) throw errors[0];

  if (errors.length > 1) throw new ExecutionCleanupError(errors);
}
