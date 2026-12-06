const KB = 1024;
const MB = 1024 * 1024;
const numberFormatter = new Intl.NumberFormat("ru-RU");

const MONTHS = [
  "янв",
  "фев",
  "мар",
  "апр",
  "май",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
] as const;

export function formatNumber(value: number | null | undefined): string {
  return value == null ? "…" : numberFormatter.format(value);
}

export function formatSnapshot(iso: string | null): string {
  if (!iso) {
    return "снимка нет";
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(iso);

  if (!match) {
    return iso;
  }

  const year = match[1] ?? "";
  const month = MONTHS[Number(match[2]) - 1];
  const day = Number(match[3]);

  if (!month || !Number.isInteger(day)) {
    return iso;
  }

  return `${day} ${month} ${year}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < KB) {
    return `${formatNumber(bytes)} Б`;
  }

  if (bytes < MB) {
    return `${round1(bytes / KB)} КБ`;
  }

  return `${round1(bytes / MB)} МБ`;
}

function round1(value: number): string {
  const rounded = Math.round(value * 10) / 10;

  return formatNumber(rounded);
}
