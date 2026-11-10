type Expiration = { id: string; at: number };

/** Индексированная куча содержит ровно один срок на живую запись кэша. */
export class ExpiryQueue {
  private readonly heap: Expiration[] = [];
  private readonly positions = new Map<string, number>();

  set(id: string, at: number): void {
    let index = this.positions.get(id);

    if (index === undefined) {
      index = this.heap.length;
      this.heap.push({ id, at });
      this.positions.set(id, index);
    }

    else this.heap[index]!.at = at;

    this.repair(index);
  }

  delete(id: string): void {
    const index = this.positions.get(id);

    if (index === undefined) return;

    const last = this.heap.pop()!;
    this.positions.delete(id);

    if (index === this.heap.length) return;

    this.heap[index] = last;
    this.positions.set(last.id, index);
    this.repair(index);
  }

  takeThrough(now: number): string[] {
    const expired: string[] = [];

    for (;;) {
      const first = this.heap[0];

      if (!first || !(first.at <= now)) break;

      expired.push(first.id);
      this.delete(first.id);
    }

    return expired;
  }

  private earlier(left: number, right: number): boolean {
    const first = this.heap[left]!.at;
    const second = this.heap[right]!.at;

    // Как и сравнение expiresAt <= now, NaN никогда не даёт истечения.
    return Number.isNaN(second) ? !Number.isNaN(first) : first < second;
  }

  private swap(left: number, right: number): void {
    const first = this.heap[left]!;
    const second = this.heap[right]!;
    this.heap[left] = second;
    this.heap[right] = first;
    this.positions.set(first.id, right);
    this.positions.set(second.id, left);
  }

  private repair(index: number): void {
    const parent = Math.floor((index - 1) / 2);

    if (index > 0 && this.earlier(index, parent)) this.rise(index);

    else this.sink(index);
  }

  private rise(index: number): void {
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);

      if (!this.earlier(index, parent)) break;

      this.swap(index, parent);
      index = parent;
    }
  }

  private sink(index: number): void {
    for (;;) {
      const left = index * 2 + 1;

      if (left >= this.heap.length) break;

      const right = left + 1;

      const next =
        right < this.heap.length && this.earlier(right, left) ? right : left;

      if (!this.earlier(next, index)) break;

      this.swap(index, next);
      index = next;
    }
  }
}
