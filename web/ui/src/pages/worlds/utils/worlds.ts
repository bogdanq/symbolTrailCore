import type { WorldCatalogRow } from "@/api/worlds/types";
import { formatBytes, formatSnapshot } from "@/shared/utils/format";

export type WorldCardModel = {
  name: string;
  dbPath: string;
  sizeLabel: string;
  dateLabel: string | null;
  error: string | null;
};

export function catalogCard(row: WorldCatalogRow): WorldCardModel {
  return {
    name: row.name,
    dbPath: row.dbPath,
    sizeLabel: row.bytes === null ? "—" : formatBytes(row.bytes),
    dateLabel: row.error ? null : formatSnapshot(row.at),
    error: row.error ? row.error.message : null,
  };
}
