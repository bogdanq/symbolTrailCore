/** Ошибки сохранённых фактов и несогласованного обновления их разрешения. */
export class FactValidationError extends Error {
  readonly cause: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "FactValidationError";
    this.cause = cause;
  }
}

export class ResolutionMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResolutionMismatchError";
  }
}
