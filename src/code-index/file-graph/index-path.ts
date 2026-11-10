/** Путь относительно корня индекса. Тот же предикат у обхода и у списка git. */
import * as path from "path";

const SKIP_DIR_NAMES = new Set([
  "node_modules",
  "keys_examples",
  "dist",
  "build",
  "coverage",
  "indexes",
]);

/** Каталог исключён по имени или является скрытым. */
export function skipIndexDir(name: string): boolean {
  return SKIP_DIR_NAMES.has(name) || name.startsWith(".");
}

function keepIndexFile(name: string, extensions: readonly string[]): boolean {
  const allowed = new Set(extensions.map((ext) => ext.toLowerCase()));

  if (!allowed.has(path.extname(name).toLowerCase())) return false;

  if (/\.generated\./.test(name)) return false;

  return true;
}

/**
 * `rel` — путь, который напечатал git (`--relative`), или путь от корня обхода.
 * Не `path.resolve`. Последнее звено — файл. Имя файла на точку само по себе остаётся.
 */
export function keepIndexPath(
  rel: string,
  extensions: readonly string[],
): boolean {
  const parts = rel.split(/[/\\]/);

  const broken = parts.some(
    (part) => part === "" || part === "." || part === "..",
  );

  if (parts.length === 0 || broken) return false;

  const file = parts[parts.length - 1];

  if (!file) return false;

  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i];

    if (!seg || skipIndexDir(seg)) return false;
  }

  return keepIndexFile(file, extensions);
}
