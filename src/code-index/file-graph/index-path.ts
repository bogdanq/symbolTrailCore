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

const INVALID_EXCLUSION =
  "exclude entries must be relative paths inside the root";

const DRIVE_PREFIX = /^[a-z]:/i;

/** Каталог исключён по имени или является скрытым. */
export function skipIndexDir(name: string): boolean {
  return SKIP_DIR_NAMES.has(name) || name.startsWith(".");
}

export function normalizeIndexExclusions(value: unknown): string[] {
  if (!Array.isArray(value))
    throw new Error("exclude must be an array of relative paths");

  const paths = new Set<string>();
  const entries: unknown[] = value;

  for (const entry of entries) {
    if (typeof entry !== "string" || !entry.trim() || entry.includes("\0"))
      throw new Error(INVALID_EXCLUSION);

    const portable = entry.replace(/\\/g, "/");

    const parts = portable.split("/").filter((part) => part && part !== ".");

    const [first] = parts;

    if (
      path.posix.isAbsolute(portable) ||
      !first ||
      DRIVE_PREFIX.test(first) ||
      parts.includes("..")
    )
      throw new Error(INVALID_EXCLUSION);

    paths.add(parts.join("/") + (portable.endsWith("/") ? "/" : ""));
  }

  return [...paths].sort();
}

export type IndexExclusions = {
  paths: readonly string[];
  matchesFile: (relative: string) => boolean;
  matchesDirectory: (relative: string) => boolean;
};

export function indexExclusions(
  exclude?: readonly string[],
): IndexExclusions | undefined {
  if (exclude === undefined) return undefined;

  const paths = normalizeIndexExclusions(exclude);

  if (!paths.length) return undefined;

  const rules = new Set(paths);

  function matches(relative: string): boolean {
    const id = relative.replace(/\\/g, "/");

    if (rules.has(id)) return true;

    for (
      let end = id.lastIndexOf("/");
      end > 0;
      end = id.lastIndexOf("/", end - 1)
    ) {
      if (rules.has(id.slice(0, end + 1))) return true;
    }

    return false;
  }

  return {
    paths,
    matchesFile: matches,
    matchesDirectory: (relative) => matches(relative + "/"),
  };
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
