import { ExpiryQueue } from "./expiry-queue.ts";

type TimedEntry = { expiresAt: number; order: number };

type ExpiryRead<Entry> = {
  entries: ReadonlyMap<string, Entry>;
  now: number;
  revision: () => number;
  expire: (id: string) => void;
};

/** Индекс сроков и удаляемый набор для вложенных обработчиков удаления. */
export class ExpiryIndex {
  private readonly queue = new ExpiryQueue();
  private readonly expiring = new Set<string>();

  set(id: string, at: number): void {
    this.expiring.delete(id);
    this.queue.set(id, at);
  }

  delete(id: string): void {
    this.expiring.delete(id);
    this.queue.delete(id);
  }

  prune<Entry extends TimedEntry>(source: ExpiryRead<Entry>): void {
    const due = this.queue.takeThrough(source.now);

    if (!due.length && !this.expiring.size) return;

    for (const id of due) this.expiring.add(id);

    const expired = [...this.expiring];

    expired.sort(
      (left, right) =>
        (source.entries.get(left)?.order ?? 0) -
        (source.entries.get(right)?.order ?? 0),
    );

    for (const id of expired) {
      const entry = source.entries.get(id);

      if (!entry || !(entry.expiresAt <= source.now)) continue;

      const revision = source.revision();
      const afterOrder = entry.order;

      source.expire(id);

      if (source.revision() !== revision) {
        // Обработчик мог сдвинуть запись в конец или добавить истёкший срок.
        this.pruneAfter(source, afterOrder);

        return;
      }
    }
  }

  private pruneAfter<Entry extends TimedEntry>(
    source: ExpiryRead<Entry>,
    afterOrder: number,
  ): void {
    for (const [id, entry] of source.entries) {
      if (entry.order > afterOrder && entry.expiresAt <= source.now)
        source.expire(id);
    }
  }
}
