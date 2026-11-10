import {
  isObject,
  readKey,
  isItemList,
  isFiniteNumber,
} from "@/api/common/handlers";
import type { Page, CursorPage } from "@/api/common/types";

function isPage<T>(
  value: unknown,
  isItem: (item: unknown) => item is T,
): value is Page<T> {
  if (!isObject(value)) {
    return false;
  }

  if (!isItemList(readKey(value, "items"), isItem)) {
    return false;
  }

  if (!isFiniteNumber(readKey(value, "total"))) {
    return false;
  }

  const page = readKey(value, "page");

  if (!isFiniteNumber(page) || page < 0) {
    return false;
  }

  const pageSize = readKey(value, "pageSize");

  if (!isFiniteNumber(pageSize) || pageSize < 1) {
    return false;
  }

  return true;
}

export function isCursorPage<T>(
  value: unknown,
  isItem: (item: unknown) => item is T,
): value is CursorPage<T> {
  if (!isObject(value)) {
    return false;
  }

  if (!isItemList(readKey(value, "items"), isItem)) {
    return false;
  }

  if (!Object.hasOwn(value, "nextCursor")) {
    return false;
  }

  const nextCursor = readKey(value, "nextCursor");

  if (nextCursor !== null && typeof nextCursor !== "string") {
    return false;
  }

  return true;
}

export function readList<T>(
  value: unknown,
  isItem: (item: unknown) => item is T,
): T[] {
  if (!Array.isArray(value)) {
    throw new Error("срез не разобран");
  }

  const items: T[] = [];

  for (const item of value) {
    if (!isItem(item)) {
      throw new Error("срез не разобран");
    }

    items.push(item);
  }

  return items;
}

export function readItem<T>(
  value: unknown,
  isItem: (item: unknown) => item is T,
): T {
  if (!isItem(value)) {
    throw new Error("срез не разобран");
  }

  return value;
}

export function readPage<T>(
  value: unknown,
  isItem: (item: unknown) => item is T,
): Page<T> {
  if (!isPage(value, isItem)) {
    throw new Error("срез не разобран");
  }

  return value;
}
