import { decodeGitPath } from "./git-path-decode.ts";

/** Текстовые заголовки точнее `diff --git`, где пробел может входить в оба пути. */
export function diffPath(chunk: string): string | undefined {
  const hunk = chunk.search(/^@@ /m);
  const metadata = (hunk < 0 ? chunk : chunk.slice(0, hunk)).split("\n");

  for (const prefix of ["+++ ", "--- "]) {
    const line = metadata.find((candidate) => candidate.startsWith(prefix));

    if (!line) continue;

    const file = decodeGitPath(line.slice(prefix.length).replace(/\t$/, ""));

    if (file !== "/dev/null") return file.slice(2);
  }

  const rename = metadata.find((line) => line.startsWith("rename to "));

  if (rename) return decodeGitPath(rename.slice("rename to ".length));

  const header = metadata[0]?.slice("diff --git ".length) ?? "";

  if (header.startsWith('"')) {
    const first = /^"(?:[^"\\]|\\.)*" /.exec(header);

    if (first) return decodeGitPath(header.slice(first[0].length)).slice(2);
  }

  for (
    let position = header.indexOf(" b/");
    position >= 0;
    position = header.indexOf(" b/", position + 1)
  ) {
    const oldPath = header.slice(2, position);
    const newPath = header.slice(position + 3);

    if (oldPath === newPath) return newPath;
  }

  return undefined;
}
