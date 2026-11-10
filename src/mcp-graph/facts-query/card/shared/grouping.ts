/** Точные ключи группируются в порядке первого появления или только по соседству. */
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
