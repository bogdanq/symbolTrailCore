/** package.json соседнего снимка: имя пакета и разбор поля `exports` в конкретные пути на диске. */
import * as fs from "fs";
import * as path from "path";
import { capturedSourceState } from "../../run/input/captured-sources.ts";
import type { FileSystem } from "../../ts-runtime/fs.ts";

type PackageJson = { name?: unknown; exports?: unknown; type?: unknown };

const EXPORT_CONDITIONS = ["import", "default", "require", "node", "browser"];

function isPackageJson(value: unknown): value is PackageJson {
  return value !== null && typeof value === "object";
}

export function readPackageJson(
  rootPath: string,
  sources?: FileSystem,
): PackageJson | undefined {
  try {
    const file = path.join(rootPath, "package.json");
    const pinned = sources?.readFile?.(file);

    if (pinned === null) return undefined;

    const captured =
      pinned === undefined ? capturedSourceState(file) : undefined;

    if (captured?.known && !captured.source) return undefined;

    const source = captured?.source;

    const raw =
      pinned ??
      (source
        ? Buffer.from(
            source.bytes.buffer,
            source.bytes.byteOffset,
            source.bytes.byteLength,
          ).toString("utf8")
        : fs.readFileSync(file, "utf-8"));

    const json: unknown = JSON.parse(raw);

    if (!isPackageJson(json)) return undefined;

    return json;
  }

  catch {
    return undefined;
  }
}

export function readPkgName(
  rootPath: string,
  alias?: string,
): string | undefined {
  if (alias) return alias;

  const name = readPackageJson(rootPath)?.name;

  if (typeof name === "string" && name) return name;

  return undefined;
}

/** Ключ карты `exports`: `@x/ui` → `.`, `@x/ui/button` → `./button`. */
export function exportKey(pkg: string, source: string): string | undefined {
  if (source === pkg) return ".";

  const prefix = `${pkg}/`;

  if (!source.startsWith(prefix)) return undefined;

  return `./${source.slice(prefix.length)}`;
}

function concreteExportPaths(root: string, target: unknown): string[] {
  if (typeof target === "string") {
    if (!target.startsWith("./")) return [];

    return [path.normalize(path.join(root, target))];
  }

  if (Array.isArray(target)) {
    return target.flatMap((item) => concreteExportPaths(root, item));
  }

  if (!target || typeof target !== "object") return [];

  const obj = target as Record<string, unknown>;

  const rest = Object.keys(obj).filter(
    (key) => key !== "types" && !EXPORT_CONDITIONS.includes(key),
  );

  const order = [
    ...EXPORT_CONDITIONS.filter((key) => key in obj),
    ...rest,
    ...("types" in obj ? ["types"] : []),
  ];

  const out: string[] = [];

  for (const key of order) out.push(...concreteExportPaths(root, obj[key]));

  return out;
}

/** Пути из карты, если ключ есть. `undefined` — ключа нет, остаётся `пакет` / `пакет/`. */
export function pathsForExportKey(
  root: string,
  exportsField: unknown,
  key: string,
): string[] | undefined {
  if (typeof exportsField === "string" || Array.isArray(exportsField)) {
    if (key !== ".") return undefined;

    return concreteExportPaths(root, exportsField);
  }

  if (!exportsField || typeof exportsField !== "object") return undefined;

  const map = exportsField as Record<string, unknown>;

  if (!Object.prototype.hasOwnProperty.call(map, key)) return undefined;

  if (map[key] == null) return [];

  return concreteExportPaths(root, map[key]);
}
