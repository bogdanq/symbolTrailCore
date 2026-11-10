import * as path from "node:path";
import type { PathAliases } from "./types.ts";

/** null отличает несовпадение от точного алиаса с пустым захватом. */
function matchPattern(importPath: string, pattern: string): string | null {
  const star = pattern.indexOf("*");

  if (star === -1) return importPath === pattern ? "" : null;

  const before = pattern.slice(0, star);
  const after = pattern.slice(star + 1);

  if (!importPath.startsWith(before) || !importPath.endsWith(after)) {
    return null;
  }

  return importPath.slice(before.length, importPath.length - after.length);
}

function withSrcStrip(absolute: string, projectRoot: string): string[] {
  const relative = path
    .relative(projectRoot, absolute)
    .split(path.sep)
    .join("/");

  return relative.startsWith("src/")
    ? [absolute, path.join(projectRoot, relative.slice(4))]
    : [absolute];
}

/** Абсолютные кандидаты без проверки существования файла. */
export function mapAliasTargets(
  importPath: string,
  aliases: PathAliases,
  projectRoot?: string,
  patterns = Object.keys(aliases.paths).sort((a, b) => b.length - a.length),
): string[] {
  const root = projectRoot ?? aliases.baseUrl;
  const mapped: string[] = [];

  for (const pattern of patterns) {
    const captured = matchPattern(importPath, pattern);

    if (captured === null) continue;

    for (const target of aliases.paths[pattern] ?? []) {
      mapped.push(path.resolve(aliases.baseUrl, target.replace("*", captured)));
    }

    break;
  }

  if (
    aliases.allowFallback !== false &&
    !mapped.length &&
    importPath.startsWith("@/")
  ) {
    const rest = importPath.slice(2);
    mapped.push(path.join(root, rest));

    mapped.push(
      path.join(
        root,
        "src",
        rest,
      ),
    );
  }

  const expanded =
    projectRoot && aliases.allowFallback !== false
      ? mapped.flatMap((absolute) => withSrcStrip(absolute, projectRoot))
      : mapped;

  return [...new Set(expanded)];
}
