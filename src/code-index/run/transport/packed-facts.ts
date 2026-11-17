/** Локальный словарь сообщения сокращает повторение длинных символов без изменения Fact. */
import type { Fact } from "../../fact-graph/model/types.ts";
import { semanticBytes } from "./semantic-bytes.ts";

const OPTIONAL_STRING_FIELDS = [
  "parent",
  "inFunction",
  "inClass",
  "overrides",
] as const;

type StringField = (typeof OPTIONAL_STRING_FIELDS)[number];

type FactRow<Value> = Omit<Fact, StringField | "symbol"> & {
  symbol: Value;
} & Partial<Record<StringField, Value>>;

type PackedFact = FactRow<number>;
type MutableFactRow = FactRow<string | number>;

export type PackedFacts = {
  strings: string[];
  rows: PackedFact[];
  decodedBytes?: number;
};

export function packFacts(
  facts: readonly Fact[],
  measureDecoded = false,
): PackedFacts {
  const strings: string[] = [];
  const indexes = new Map<string, number>();
  let decodedBytes = 32;

  const intern = (value: string): number => {
    const previous = indexes.get(value);

    if (previous !== undefined) return previous;

    const index = strings.length;
    indexes.set(value, index);
    strings.push(value);

    return index;
  };

  const rows = facts.map((fact): PackedFact => {
    if (measureDecoded) decodedBytes += 16 + semanticBytes(fact);

    const row: MutableFactRow = { ...fact };
    row.symbol = intern(fact.symbol);

    for (const field of OPTIONAL_STRING_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(fact, field)) continue;

      const value = fact[field];
      row[field] = value === undefined ? undefined : intern(value);
    }

    return row as PackedFact;
  });

  return { strings, rows, ...(measureDecoded ? { decodedBytes } : {}) };
}

function isPackedRow(value: unknown): value is PackedFact {
  if (!value || typeof value !== "object") return false;

  const fact = value as Record<string, unknown>;

  if (
    (fact.role !== "decl" &&
      fact.role !== "call" &&
      fact.role !== "ref" &&
      fact.role !== "type") ||
    typeof fact.name !== "string" ||
    typeof fact.line !== "number" ||
    !Number.isSafeInteger(fact.symbol)
  )
    return false;

  for (const field of OPTIONAL_STRING_FIELDS) {
    if (fact[field] !== undefined && !Number.isSafeInteger(fact[field]))
      return false;
  }

  return true;
}

export function isPackedFacts(value: unknown): value is PackedFacts {
  if (!value || typeof value !== "object") return false;

  const record = value as Record<string, unknown>;

  return (
    Array.isArray(record.strings) &&
    record.strings.every((text) => typeof text === "string") &&
    Array.isArray(record.rows) &&
    record.rows.every(isPackedRow) &&
    (record.decodedBytes === undefined ||
      (typeof record.decodedBytes === "number" &&
        Number.isSafeInteger(record.decodedBytes) &&
        record.decodedBytes >= 0))
  );
}

/** Владение rows передаётся только для свежего результата deserialize; обычный вход не меняется. */
export function unpackFacts(packed: PackedFacts, consumeRows = false): Fact[] {
  const text = (index: number): string => {
    const value = packed.strings[index];

    if (!Number.isSafeInteger(index) || index < 0 || typeof value !== "string")
      throw new Error(`Invalid packed fact string index: ${index}`);

    return value;
  };

  const restore = (row: PackedFact): Fact => {
    const fact: MutableFactRow = consumeRows ? row : { ...row };
    fact.symbol = text(row.symbol);

    for (const field of OPTIONAL_STRING_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(row, field)) continue;

      const value = row[field];
      fact[field] = value === undefined ? undefined : text(value);
    }

    return fact as Fact;
  };

  if (consumeRows) {
    const rows: MutableFactRow[] = packed.rows;

    for (const row of packed.rows) restore(row);

    return rows as Fact[];
  }

  return packed.rows.map(restore);
}
