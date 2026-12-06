import { formatNumber } from "@/shared/utils/format";

export function metric(
  count: number | null,
  one: string,
  few: string,
  many: string,
): string {
  if (count === null) {
    return "—";
  }

  return ru(
    count,
    one,
    few,
    many,
  );
}

export function ru(
  count: number,
  one: string,
  few: string,
  many: string,
): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const formatted = formatNumber(count);

  if (mod10 === 1 && mod100 !== 11) {
    return `${formatted} ${one}`;
  }

  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${formatted} ${few}`;
  }

  return `${formatted} ${many}`;
}
