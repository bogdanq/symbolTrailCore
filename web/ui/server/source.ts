import fs from "node:fs";
import { StringDecoder } from "node:string_decoder";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { SourceSlice } from "../src/api/source/types.ts";
import { SOURCE_PAGE_SIZE } from "../src/api/source/types.ts";
import { SliceNotFound } from "./sql-util.ts";

const SOURCE_WINDOW = 10;
const MAX_SOURCE_LINES = 500;
const SOURCE_BUFFER_BYTES = 64 * 1024;
const SOURCE_CACHE_FILES = 16;
const NEWLINE_BYTE = 0x0a;

type LineIndex = {
  stamp: string;
  offsets: number[];
  textOffsets: number[];
  size: number;
  textSize: number;
};

type SourcePlace = {
  id: number;
  repo: string;
  file: string;
  line: number;
  nameOffset: number | null;
};

type PlaceSource = {
  source: SourceSlice | null;
  sourceError: string | null;
  column?: number;
};

const indexes = new Map<string, LineIndex>();

function lineIndex(fd: number, absPath: string): LineIndex {
  const stat = fs.fstatSync(fd);
  const stamp = `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  const previous = indexes.get(absPath);

  if (previous?.stamp === stamp) {
    indexes.delete(absPath);
    indexes.set(absPath, previous);

    return previous;
  }

  const offsets = [0];
  const textOffsets = [0];
  const decoder = new StringDecoder("utf8");
  const buffer = Buffer.allocUnsafe(SOURCE_BUFFER_BYTES);
  let position = 0;
  let textPosition = 0;

  while (position < stat.size) {
    const length = fs.readSync(
      fd,
      buffer,
      0,
      buffer.length,
      position,
    );

    if (length === 0) throw new Error("исходник изменился во время чтения");

    const bytes = buffer.subarray(0, length);
    const text = decoder.write(bytes);
    let textLineStart = 0;

    // UTF-8 и декодированный текст сохраняют одинаковый порядок переводов строк.
    for (
      let newline = bytes.indexOf(NEWLINE_BYTE);
      newline !== -1;
      newline = bytes.indexOf(NEWLINE_BYTE, newline + 1)
    ) {
      textLineStart = text.indexOf("\n", textLineStart) + 1;
      offsets.push(position + newline + 1);
      textOffsets.push(textPosition + textLineStart);
    }

    textPosition += text.length;
    position += length;
  }

  const result = {
    stamp,
    offsets,
    textOffsets,
    size: stat.size,
    textSize: textPosition + decoder.end().length,
  };

  indexes.delete(absPath);
  indexes.set(absPath, result);

  if (indexes.size > SOURCE_CACHE_FILES) {
    const first = indexes.keys().next().value;

    if (first !== undefined) indexes.delete(first);
  }

  return result;
}

function sourceColumn(
  index: LineIndex,
  place: SourcePlace,
): number | undefined {
  const { line, nameOffset } = place;
  const start = index.textOffsets[line - 1];
  const next = index.textOffsets[line];
  const end = next === undefined ? index.textSize : next - 1;

  if (
    nameOffset === null ||
    start === undefined ||
    nameOffset < start ||
    nameOffset >= end
  )
    return undefined;

  return nameOffset - start + 1;
}

function sourceRange(
  fd: number,
  absPath: string,
  index: LineIndex,
  start: number,
  count: number,
): SourceSlice {
  const totalLines = index.offsets.length;

  const startLine =
    start > totalLines
      ? Math.floor((totalLines - 1) / count) * count + 1
      : Math.max(1, start);

  const endLine = Math.min(totalLines, startLine + count - 1);
  const from = index.offsets[startLine - 1] ?? 0;

  const end =
    endLine < totalLines
      ? (index.offsets[endLine] ?? index.size) - 1
      : index.size;

  const buffer = Buffer.alloc(Math.max(0, end - from));
  let read = 0;

  while (read < buffer.length) {
    const length = fs.readSync(
      fd,
      buffer,
      read,
      buffer.length - read,
      from + read,
    );

    if (length === 0) throw new Error("исходник изменился во время чтения");

    read += length;
  }

  return {
    absPath,
    text: buffer.toString("utf8"),
    startLine,
    endLine,
    totalLines,
    nextStart: endLine < totalLines ? endLine + 1 : null,
  };
}

function windowStart(line: number, total: number): number {
  return Math.max(
    1,
    Math.min(line - Math.floor(SOURCE_WINDOW / 2), total - SOURCE_WINDOW + 1),
  );
}

function positive(raw: string | null | undefined, fallback: number): number {
  const value = Number(raw);

  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export function readSource(
  db: IndexDb,
  repo: string,
  file: string,
  line: string | null,
  span: string | null,
  start?: string | null,
  count?: string | null,
): SourceSlice {
  const row = db
    .prepare<[string, string], { abs_path: string }>(
      "SELECT abs_path FROM file WHERE repo = ? AND id = ?",
    )
    .get(repo, file);

  if (!row) throw new SliceNotFound();

  const fd = fs.openSync(row.abs_path, "r");

  try {
    const index = lineIndex(fd, row.abs_path);
    const aroundLine = positive(line, 1);
    const window = start == null && span !== "full" && line != null;

    const size = window
      ? SOURCE_WINDOW
      : Math.min(MAX_SOURCE_LINES, positive(count, SOURCE_PAGE_SIZE));

    const first = window
      ? windowStart(aroundLine, index.offsets.length)
      : positive(start, Math.floor((aroundLine - 1) / size) * size + 1);

    return sourceRange(
      fd,
      row.abs_path,
      index,
      first,
      size,
    );
  }

  finally {
    fs.closeSync(fd);
  }
}

export function readSourceBatch(
  db: IndexDb,
  places: readonly SourcePlace[],
): Map<number, PlaceSource> {
  const results = new Map<number, PlaceSource>();

  const files = new Map<
    string,
    { repo: string; file: string; places: SourcePlace[] }
  >();

  for (const place of places) {
    const key = JSON.stringify([place.repo, place.file]);

    const group = files.get(key) ?? {
      repo: place.repo,
      file: place.file,
      places: [],
    };

    group.places.push(place);
    files.set(key, group);
  }

  if (files.size === 0) return results;

  const groups = [...files.values()];

  const paths = db
    .prepare<unknown[], { repo: string; file: string; abs_path: string }>(
      `
    SELECT repo, id AS file, abs_path FROM file
    WHERE ${groups.map(() => "(repo = ? AND id = ?)").join(" OR ")}
  `,
    )
    .all(...groups.flatMap((group) => [group.repo, group.file]));

  const byFile = new Map(
    paths.map((row) => [JSON.stringify([row.repo, row.file]), row.abs_path]),
  );

  for (const [key, group] of files) {
    let fd: number | undefined;

    try {
      const absPath = byFile.get(key);

      if (!absPath) throw new SliceNotFound();

      fd = fs.openSync(absPath, "r");
      const index = lineIndex(fd, absPath);
      const windows = new Map<number, SourceSlice>();

      for (const place of group.places) {
        const first = windowStart(place.line, index.offsets.length);
        let source = windows.get(first);

        if (!source) {
          source = sourceRange(
            fd,
            absPath,
            index,
            first,
            SOURCE_WINDOW,
          );

          windows.set(first, source);
        }

        const column = sourceColumn(index, place);

        results.set(place.id, {
          source,
          sourceError: null,
          ...(column === undefined ? {} : { column }),
        });
      }
    }

    catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);

      for (const place of group.places)
        results.set(place.id, { source: null, sourceError: message });
    }

    finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }

  return results;
}
