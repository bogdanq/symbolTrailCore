/** Общие проверки JSON-значений без преобразования сохранённого синтаксиса. */
export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isString(value: unknown): value is string {
  return typeof value === "string";
}

export function isStrings(value: unknown): boolean {
  return Array.isArray(value) && value.every(isString);
}

export function isPosition(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isLine(value: unknown): boolean {
  return isPosition(value) && value > 0;
}

export function isRange(value: unknown): boolean {
  return (
    record(value) &&
    isPosition(value.start) &&
    isPosition(value.end) &&
    value.end >= value.start
  );
}

export function isOneOf(value: unknown, choices: readonly string[]): boolean {
  return isString(value) && choices.includes(value);
}

export function optional(
  value: unknown,
  validate: (field: unknown) => boolean,
): boolean {
  return value === undefined || validate(value);
}

export function optionalFields(
  value: Record<string, unknown>,
  keys: readonly string[],
  validate: (field: unknown) => boolean,
): boolean {
  return keys.every((key) => optional(value[key], validate));
}
