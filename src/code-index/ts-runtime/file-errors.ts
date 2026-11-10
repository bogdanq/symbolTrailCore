/** Отсутствующий путь — штатный промах FS; остальные ошибки требуют обработки. */
export function missingPath(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}
