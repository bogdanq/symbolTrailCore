/** Ошибка формата синтаксического кэша с сохранением исходной причины. */
export class ParseCacheError extends Error {
  readonly cause: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "ParseCacheError";
    this.cause = cause;
  }
}
