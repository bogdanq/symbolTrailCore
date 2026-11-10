const GIT_PATH_ESCAPES: Readonly<Record<string, string>> = {
  a: "\u0007",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
};

/** Пути Git используют C-экранирование; восьмеричные escape — байты UTF-8. */
export function decodeGitPath(value: string): string {
  if (!value.startsWith('"') || !value.endsWith('"')) return value;

  const text = value.slice(1, -1);
  const chunks: Buffer[] = [];
  let start = 0;

  for (const match of text.matchAll(/\\([0-7]{1,3}|[\\"abfnrtv])/g)) {
    chunks.push(Buffer.from(text.slice(start, match.index)));
    const escaped = match[1]!;

    chunks.push(
      /^[0-7]/.test(escaped)
        ? Buffer.from([Number.parseInt(escaped, 8)])
        : Buffer.from(GIT_PATH_ESCAPES[escaped] ?? escaped),
    );

    start = match.index + match[0].length;
  }

  chunks.push(Buffer.from(text.slice(start)));

  return Buffer.concat(chunks).toString("utf8");
}
