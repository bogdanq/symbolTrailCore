/** Область и секция map поверх общего переносимого курсора. */
import { ContinuationError, readContinuation } from "../shared/continuation.ts";

const MAP_SECTIONS = ["doors", "neighbors", "inside", "hotspot"] as const;

export type MapSection = (typeof MAP_SECTIONS)[number];

export type MapMore = {
  all?: boolean;
  section?: MapSection;
  area?: string;
  cursor: number;
};

function isSection(value: string): value is MapSection {
  return (MAP_SECTIONS as readonly string[]).includes(value);
}

export function mapScope(section: MapSection, area: string): string {
  return `${section}\0${area}`;
}

/** Старые смещения секций принимаются; новые хвосты сохраняют выбранный каталог. */
export function parseMapMore(more?: string): MapMore {
  const text = more?.trim();
  const token = readContinuation(text);

  if (token) {
    const [section, area, extra] = token.key?.split("\0") ?? [];

    if (
      !section ||
      !isSection(section) ||
      extra !== undefined ||
      area === undefined ||
      area === ""
    )
      throw new ContinuationError("invalid");

    return { section, area, cursor: token.offset };
  }

  if (!text) return { cursor: 0 };

  if (text === "all") return { all: true, cursor: 0 };

  const space = text.indexOf(" ");
  const section = text.slice(0, space);
  const offset = text.slice(space + 1);

  if (
    space <= 0 ||
    !isSection(section) ||
    !/^\d+$/.test(offset) ||
    !Number.isSafeInteger(Number(offset))
  )
    throw new ContinuationError("invalid");

  return { section, cursor: Number(offset) };
}
