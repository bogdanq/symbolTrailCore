/** Стадии сборки друг под другом. Процент строки — done/total этой стадии. */
import { writeOutput } from "../../../cli/output.ts";

export type ProgressStage = "scan" | "parse" | "types" | "blame" | "write";

/** Длительности фаз одного репозитория. Складывать между репозиториями нельзя: они идут одновременно. */
export type PhaseDurations = {
  /** Прошедшее время до готовности файлов корня, без сложения параллельных задач. */
  parseMs: number;
  tscMs: number;
  /** Прошедшее время Git-стадии корня, без сложения параллельных задач. */
  blameMs: number;
  /** Размер конуса разрешения; отличается от числа заново разобранных файлов. */
  resolveFiles?: number;
};

function phaseSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

/** `phases app parse 1.2s tsc 11.4s blame 3.1s` */
export function formatRepoPhases(name: string, phases: PhaseDurations): string {
  const resolved =
    phases.resolveFiles == null ? "" : ` resolve ${phases.resolveFiles} files`;

  return `phases ${name} parse ${phaseSeconds(phases.parseMs)} tsc ${phaseSeconds(phases.tscMs)} blame ${phaseSeconds(phases.blameMs)}${resolved}`;
}

/** Стена всего запуска, включая scan, IPC, разрешение и публикацию. */
export function formatTotalPhase(ms: number): string {
  return `phases total ${phaseSeconds(ms)}`;
}

/** `phases sqlite 0.6s` — стена записи, не сумма по репозиториям. */
export function formatSqlitePhase(ms: number): string {
  return `phases sqlite ${phaseSeconds(ms)}`;
}

const STAGE_ORDER: ProgressStage[] = [
  "scan",
  "parse",
  "blame",
  "types",
  "write",
];

/** Пока общий объём неизвестен, поток логов обновляется через каждые 100 элементов. */
const UNKNOWN_TOTAL_BUCKET_SIZE = 100;

/** Подпись на stderr: имя стадии и единица счётчика. */
const STAGE_LABEL: Record<ProgressStage, { name: string; unit: string }> = {
  scan: { name: "scan", unit: "roots" },
  parse: { name: "parse", unit: "files" },
  types: { name: "tsc", unit: "repos" },
  blame: { name: "blame", unit: "files" },
  write: { name: "sqlite", unit: "repos" },
};

export type ProgressSink = {
  isTTY: boolean;
  write: (chunk: string) => void;
};

type StageState = { done: number; total: number | undefined; known: boolean };

function defaultSink(): ProgressSink {
  return {
    isTTY: process.stderr.isTTY === true,
    write: (chunk) => writeOutput("stderr", chunk),
  };
}

function countPercent(done: number, total: number): number {
  if (total <= 0) return 0;

  return Math.floor((100 * Math.min(done, total)) / total);
}

export class IndexProgress {
  private readonly stages: Record<ProgressStage, StageState>;
  private lastBucket = "";
  private lastBlock = "";
  /** Сколько строк блока сейчас на экране. TTY возвращает курсор на это число. */
  private drawn = 0;
  private closed = false;

  constructor(private readonly sink: ProgressSink = defaultSink()) {
    this.stages = {
      scan: { done: 0, total: 0, known: false },
      parse: { done: 0, total: 0, known: false },
      types: { done: 0, total: 0, known: false },
      blame: { done: 0, total: 0, known: false },
      write: { done: 0, total: 0, known: false },
    };
  }

  /** Задать объём стадии; undefined — объём пока неизвестен. Повторный вызов заменяет счётчики. */
  set(stage: ProgressStage, done: number, total: number | undefined): void {
    if (this.closed) return;

    this.stages[stage] = { done, total, known: true };
    this.render();
  }

  tick(stage: ProgressStage): void {
    if (this.closed) return;

    const row = this.stages[stage];

    if (!row.known) row.known = true;

    row.done += 1;
    this.render();
  }

  /**
   * Строка лога над блоком. На TTY блок под ней перерисовывается,
   * лог не затирается следующим тиком.
   */
  log(message: string): void {
    if (this.closed) return;

    let chunk = "";

    if (this.sink.isTTY && this.drawn > 0) chunk += `\x1b[${this.drawn}A`;

    if (this.sink.isTTY) chunk += "\x1b[2K";

    chunk += `${message}\n`;
    this.drawn = 0;
    this.lastBlock = "";
    this.sink.write(chunk);
    this.render(true);
  }

  end(): void {
    this.render(true);
    this.closed = true;
  }

  private rows(): string[] {
    const out: string[] = [];

    for (const name of STAGE_ORDER) {
      const row = this.stages[name];

      if (!row.known || (row.total !== undefined && row.total <= 0)) {
        continue;
      }

      const label = STAGE_LABEL[name];

      const pct =
        row.total === undefined ? "?" : countPercent(row.done, row.total);

      out.push(
        `${label.name.padEnd(6)}  ${String(pct).padStart(3)}%  ${row.done}/${row.total ?? "?"} ${label.unit}`,
      );
    }

    return out;
  }

  private render(force = false): void {
    const rows = this.rows();
    const block = rows.join("\n");

    if (block === this.lastBlock && !force) return;

    this.lastBlock = block;

    if (rows.length === 0 && (!this.sink.isTTY || this.drawn === 0)) return;

    if (!this.sink.isTTY) {
      const bucket = STAGE_ORDER.map((name) => {
        const row = this.stages[name];

        if (!row.known || (row.total !== undefined && row.total <= 0)) {
          return "";
        }

        if (row.total === undefined) {
          return `?${Math.floor(row.done / UNKNOWN_TOTAL_BUCKET_SIZE)}`;
        }

        return String(Math.floor(countPercent(row.done, row.total) / 10));
      }).join(",");

      if (!force && bucket === this.lastBucket) return;

      this.lastBucket = bucket;
      this.sink.write(`${block}\n`);

      return;
    }

    let chunk = "";

    if (this.drawn > 0) chunk += `\x1b[${this.drawn}A`;

    const lineCount = Math.max(rows.length, this.drawn);

    for (let index = 0; index < lineCount; index++) {
      chunk += `${rows[index] ?? ""}\x1b[K\n`;
    }

    const removed = this.drawn - rows.length;

    if (removed > 0) chunk += `\x1b[${removed}A`;

    this.sink.write(chunk);
    this.drawn = rows.length;
  }
}
