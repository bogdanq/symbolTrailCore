/** Покрытие живёт в экземпляре MCP; вычислительный кэш его не определяет. */
import type { PreparedCard } from "../facts-query/card/shared/delivery/prepared-card.ts";
import { covers, includeRange } from "./ranges.ts";
import { SourceViewCache } from "./view-cache.ts";
import {
  sourceFileKey,
  type Interval,
  type SourceLine,
  type SourceSpan,
} from "./types.ts";

type FileCoverage = { hash: string; ranges: readonly Interval[] };

export class SourceHistory {
  private readonly files: Map<string, FileCoverage>;
  private readonly progress: Map<string, readonly Interval[]>;
  private readonly views: SourceViewCache;

  constructor(previous?: SourceHistory) {
    this.files = new Map(previous?.files);
    this.progress = new Map(previous?.progress);
    this.views = new SourceViewCache(previous?.views);
  }

  covered(source: SourceLine): boolean {
    const file = this.files.get(sourceFileKey(source));

    return (
      file?.hash === source.hash &&
      covers(file.ranges, { start: source.line, end: source.line + 1 })
    );
  }

  private mark(source: SourceLine): void {
    const key = sourceFileKey(source);
    const previous = this.files.get(key);

    const ranges = includeRange(
      previous?.hash === source.hash ? previous.ranges : [],
      { start: source.line, end: source.line + 1 },
    );

    this.files.set(key, { hash: source.hash, ranges });
  }

  receiveAll(sources: readonly SourceSpan[]): void {
    for (const span of sources) {
      for (const source of span.lines) this.mark(source);
    }
  }

  /** Разрезанная транспортом строка учитывается только после всех её частей. */
  receive(
    key: string,
    sources: readonly SourceSpan[],
    start: number,
    end: number,
  ): void {
    if (!sources.length) return;

    const ranges = includeRange(this.progress.get(key) ?? [], { start, end });
    this.progress.set(key, ranges);

    let low = 0;
    let high = sources.length;

    while (low < high) {
      const middle = Math.floor((low + high) / 2);

      if (sources[middle].end <= start) low = middle + 1;

      else high = middle;
    }

    for (let index = low; index < sources.length; index++) {
      const span = sources[index];

      if (span.start >= end) break;

      if (covers(ranges, span)) this.receiveAll([span]);
    }
  }

  saveView(base: PreparedCard, card: PreparedCard): void {
    this.views.save(base, card);
  }

  loadView(
    query: string,
    hash: string,
    base: PreparedCard,
  ): PreparedCard | undefined {
    return this.views.load(
      query,
      hash,
      base,
    );
  }
}

/** Один реестр на экземпляр MCP; неуспешный пакет не расходует покрытие. */
export class SourceDeliverySession {
  private history = new SourceHistory();
  private pending = Promise.resolve();

  async run<T>(operation: (history: SourceHistory) => Promise<T>): Promise<T> {
    const previous = this.pending;

    let release = () => {};

    this.pending = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;

    try {
      const draft = new SourceHistory(this.history);

      const value = await operation(draft);
      this.history = draft;

      return value;
    }

    finally {
      release();
    }
  }
}
