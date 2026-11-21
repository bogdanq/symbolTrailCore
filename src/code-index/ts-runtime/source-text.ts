/** Декодирование текста как в TypeScript без загрузки самого компилятора. */
export function typescriptText(bytes: Buffer): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    // Перестановка байтов допустима только в локальной копии, не в общем снимке.
    const content = Buffer.from(bytes.subarray(2, bytes.length & ~1));

    return content.swap16().toString("utf16le");
  }

  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return bytes.toString("utf16le", 2);

  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    return bytes.toString("utf8", 3);

  return bytes.toString("utf8");
}
