export function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readKey(value: object, key: string): unknown {
  if (!Object.hasOwn(value, key)) {
    return undefined;
  }

  const found: unknown = Reflect.get(value, key);

  return found;
}

export function requiredString(value: object, key: string): boolean {
  return typeof readKey(value, key) === "string";
}

export function requiredNumber(value: object, key: string): boolean {
  return typeof readKey(value, key) === "number";
}

export function requiredBoolean(value: object, key: string): boolean {
  return typeof readKey(value, key) === "boolean";
}

export function requiredNullableString(value: object, key: string): boolean {
  if (!Object.hasOwn(value, key)) {
    return false;
  }

  const raw = readKey(value, key);

  return raw === null || typeof raw === "string";
}

export function requiredNullableNumber(value: object, key: string): boolean {
  if (!Object.hasOwn(value, key)) {
    return false;
  }

  const raw = readKey(value, key);

  return raw === null || typeof raw === "number";
}

export function optionalString(value: object, key: string): boolean {
  if (!Object.hasOwn(value, key)) {
    return true;
  }

  return typeof readKey(value, key) === "string";
}

export function optionalNumber(value: object, key: string): boolean {
  if (!Object.hasOwn(value, key)) {
    return true;
  }

  return typeof readKey(value, key) === "number";
}

export function isStringList(value: unknown): value is string[] {
  if (!Array.isArray(value)) {
    return false;
  }

  for (const item of value) {
    if (typeof item !== "string") {
      return false;
    }
  }

  return true;
}

export function isItemList<T>(
  value: unknown,
  isItem: (item: unknown) => item is T,
): boolean {
  if (!Array.isArray(value)) {
    return false;
  }

  for (const item of value) {
    if (!isItem(item)) {
      return false;
    }
  }

  return true;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function optionalList<T>(
  value: object,
  key: string,
  isItem: (item: unknown) => item is T,
): boolean {
  if (!Object.hasOwn(value, key)) {
    return true;
  }

  return isItemList(readKey(value, key), isItem);
}

export function isEdgeKind(value: unknown): value is "import" | "reexport" {
  return value === "import" || value === "reexport";
}
