const PAGE_NUMBER = /^(?:0|[1-9]\d*)$/;

export const DEFAULT_PAGE_SIZE = 50;

export function pageNumberOf(raw: string | null): number {
  if (raw === null || !PAGE_NUMBER.test(raw)) {
    return 0;
  }

  const value = Number(raw);

  return Number.isSafeInteger(value) ? value : 0;
}

export function pageCountOf(total: number, pageSize: number): number {
  if (total <= 0 || pageSize < 1) {
    return 1;
  }

  return Math.ceil(total / pageSize);
}
