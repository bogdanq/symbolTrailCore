/** Ошибка вычисления остаётся первичной, а ошибка освобождения сохраняется рядом с ней. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class SemanticCleanupError extends Error {
  readonly errors: readonly unknown[];
  readonly cause: unknown;

  constructor(primary: unknown, cleanup: unknown) {
    super(
      `${messageOf(primary)}; semantic cleanup failed: ${messageOf(cleanup)}`,
    );

    this.name = "SemanticCleanupError";
    this.errors = [primary, cleanup];
    this.cause = primary;
  }
}

export function appendSemanticCleanupError(
  primary: unknown,
  cleanup: unknown,
): SemanticCleanupError {
  return new SemanticCleanupError(primary, cleanup);
}

export function closeAfterSemanticFailure(
  primary: unknown,
  close: () => void,
): unknown {
  try {
    close();

    return primary;
  }

  catch (cleanup) {
    return appendSemanticCleanupError(primary, cleanup);
  }
}
