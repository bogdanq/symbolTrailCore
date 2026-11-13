import { groupByKey } from "./grouping.ts";

type RepoGroup<T> = { repo?: string; items: T[] };

/** Производитель секции сохраняет снимок; его заголовок печатает только сборщик карточки. */
export type RepoSection = {
  repo?: string;
  lines: readonly string[];
  flat?: boolean;
};

/** Путь файла уникален только внутри снимка. */
export function repoFileKey(place: { repo?: string; file: string }): string {
  return `${place.repo ?? ""}\0${place.file}`;
}

/** Один снимок подряд. Пустое имя — шапки нет. */
export function groupsByRepo<T extends { repo?: string }>(
  items: readonly T[],
): RepoGroup<T>[] {
  return groupByKey(items, (item) => item.repo ?? "").map(
    ({ key, items: grouped }) => ({
      ...(key ? { repo: key } : {}),
      items: grouped,
    }),
  );
}

/** Секции снимка под явной репо-шапкой; снимок выбранного объявления идёт первым. */
export function repoSectionLines(
  sections: readonly RepoSection[],
  separate = true,
  inheritedRepo?: string,
): string[] {
  const lines: string[] = [];
  const groups = groupsByRepo(sections);

  const own = inheritedRepo
    ? groups.findIndex((group) => group.repo === inheritedRepo)
    : -1;

  if (own > 0) groups.unshift(...groups.splice(own, 1));

  for (const bucket of groups) {
    const heading = bucket.repo ? `repo ${bucket.repo}` : undefined;

    if (lines.length) lines.push("");

    if (heading) lines.push(heading);

    for (const [index, section] of bucket.items.entries()) {
      if (separate && index > 0) lines.push("");

      for (const line of section.lines) {
        lines.push(heading && line && !section.flat ? ` ${line}` : line);
      }
    }
  }

  return lines;
}

/** Родитель id файла. `src/a.ts` → `src`. Файл в корне репозитория → пустая строка. */
export function parentDir(file: string): string {
  const slash = file.lastIndexOf("/");

  return slash <= 0 ? "" : file.slice(0, slash);
}

/** Файл сам префикс или лежит внутри него. `src/a` не захватывает `src/ab`. */
export function underPrefix(prefix: string, file: string): boolean {
  return file === prefix || file.startsWith(`${prefix}/`);
}
