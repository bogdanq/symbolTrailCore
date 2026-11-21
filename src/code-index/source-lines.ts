/** Начала строк в единицах исходника: UTF-16 для string, байты для Buffer. */
const LINE_FEED_CODE = 10;

export class SourceLines {
  readonly starts = [0];
  private readonly length: number;

  constructor(source: string | Buffer) {
    this.length = source.length;

    for (let offset = 0; offset < source.length; offset++) {
      const code =
        typeof source === "string" ? source.charCodeAt(offset) : source[offset];

      if (code === LINE_FEED_CODE) this.starts.push(offset + 1);
    }
  }

  lineAt(offset: number): number {
    const end = Math.max(0, Math.min(offset, this.length));
    let low = 0;
    let high = this.starts.length;

    while (low < high) {
      const middle = Math.floor((low + high) / 2);

      if (this.starts[middle]! <= end) low = middle + 1;

      else high = middle;
    }

    return low;
  }
}
