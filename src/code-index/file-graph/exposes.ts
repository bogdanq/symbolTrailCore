/** Ручная карта публичных модулей; пустая карта отключает автоматический поиск. */
export function isExposes(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;

  return Object.entries(value).every(
    ([key, target]) =>
      key.trim().length > 0 &&
      typeof target === "string" &&
      target.trim().length > 0,
  );
}
