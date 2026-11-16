/** Сырой разбор привязан к file-map; разрешение работает с копией фактов. */
import type { Node } from "../../file-graph/types.ts";
import type { ParsedFile } from "./parse-pool.ts";

/** Смена версии пересчитывает синтаксис и сохранённые результаты разрешения. */
export const PARSE_CACHE_VERSION = 40;

const parsedByMap = new WeakMap<object, Map<string, ParsedFile>>();
const resolutionByMap = new WeakMap<object, ReadonlySet<string>>();

export function bindParsedFiles(
  fileMap: Record<string, Node>,
  parsed: Map<string, ParsedFile>,
): void {
  parsedByMap.set(fileMap, parsed);
}

export function parsedFilesOf(
  fileMap: Record<string, Node>,
): Map<string, ParsedFile> | undefined {
  return parsedByMap.get(fileMap);
}

export function bindResolutionFiles(
  fileMap: Record<string, Node>,
  ids: ReadonlySet<string>,
): void {
  resolutionByMap.set(fileMap, ids);
}

export function resolutionFilesOf(
  fileMap: Record<string, Node>,
): ReadonlySet<string> | undefined {
  return resolutionByMap.get(fileMap);
}
