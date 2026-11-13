/** Точные ключи группируются в порядке первого появления или только по соседству. */
import { markFileSection } from "../../../source-delivery/output.ts";

export function groupByKey<T, Key>(
  items: readonly T[],
  keyOf: (item: T) => Key,
  options: { adjacent?: boolean } = {},
): { key: Key; items: T[] }[] {
  const groups: { key: Key; items: T[] }[] = [];
  const at = new Map<Key, (typeof groups)[number]>();

  for (const item of items) {
    const key = keyOf(item);
    let group = at.get(key);

    if (!group) {
      group = { key, items: [] };

      if (options.adjacent) at.clear();

      at.set(key, group);
      groups.push(group);
    }

    group.items.push(item);
  }

  return groups;
}

type FileGroupSpec<T> = {
  pad?: number;
  fileLine?: (file: string, items: T[]) => string;
  one?: (item: T) => string[];
  lines: (items: T[], file: string) => string[];
};

/** Файл печатается один раз в пределах уже выбранного снимка и смысловой секции. */
export function printFileGroups<T extends { file: string }>(
  items: readonly T[],
  spec: FileGroupSpec<T>,
): string[] {
  const pad = " ".repeat(spec.pad ?? 0);
  const lines: string[] = [];

  for (const group of groupByKey(items, (item) => item.file)) {
    if (lines.length) lines.push("");

    const [item] = group.items;
    const body: string[] = [];

    if (group.items.length === 1 && item && spec.one) {
      for (const line of spec.one(item)) body.push(line ? `${pad}${line}` : "");
    }

    else {
      body.push(
        `${pad}${spec.fileLine?.(group.key, group.items) ?? group.key}`,
      );

      for (const line of spec.lines(group.items, group.key)) {
        body.push(line ? `${pad} ${line}` : "");
      }
    }

    for (const line of markFileSection(body)) lines.push(line);
  }

  return lines;
}
