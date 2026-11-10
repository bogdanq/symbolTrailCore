/** Разбиение строк на участки с одним самым узким decl, без обхода каждой строки. */
import type { DeclLines } from "./git-types.ts";

export type DeclRange = DeclLines & { span_start: number; span_end: number };

type RankedDecl = { declaration: DeclRange; order: number };

type DeclSegment = { start: number; end: number; declaration: DeclRange };

/** Меньше строк → меньше span → позже start → первый в исходном массиве. */
function compareDeclarations(a: RankedDecl, b: RankedDecl): number {
  const left = a.declaration;
  const right = b.declaration;

  return (
    left.line_end - left.line_start - (right.line_end - right.line_start) ||
    left.span_end - left.span_start - (right.span_end - right.span_start) ||
    right.span_start - left.span_start ||
    a.order - b.order
  );
}

/** Куча активных decl: завершившиеся интервалы снимаются при выходе на вершину. */
class ActiveDeclarations {
  private readonly heap: RankedDecl[] = [];

  add(item: RankedDecl): void {
    let index = this.heap.length;

    this.heap.push(item);

    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      const previous = this.heap[parent]!;

      if (compareDeclarations(previous, item) <= 0) break;

      this.heap[index] = previous;
      index = parent;
    }

    this.heap[index] = item;
  }

  at(line: number): DeclRange | undefined {
    while (this.heap[0] && this.heap[0].declaration.line_end < line) {
      const last = this.heap.pop()!;

      if (this.heap.length === 0) break;

      let index = 0;

      while (index * 2 + 1 < this.heap.length) {
        let child = index * 2 + 1;
        const right = child + 1;

        if (
          right < this.heap.length &&
          compareDeclarations(this.heap[right]!, this.heap[child]!) < 0
        )
          child = right;

        if (compareDeclarations(last, this.heap[child]!) <= 0) break;

        this.heap[index] = this.heap[child]!;
        index = child;
      }

      this.heap[index] = last;
    }

    return this.heap[0]?.declaration;
  }
}

export function declSegments(declarations: DeclRange[]): DeclSegment[] {
  const starts: RankedDecl[] = [];
  const boundaries = new Set<number>();

  for (const [order, declaration] of declarations.entries()) {
    starts.push({ declaration, order });
    boundaries.add(declaration.line_start);
    boundaries.add(declaration.line_end + 1);
  }

  starts.sort((a, b) => a.declaration.line_start - b.declaration.line_start);
  const points = [...boundaries].sort((a, b) => a - b);
  const active = new ActiveDeclarations();
  const segments: DeclSegment[] = [];
  let next = 0;

  for (let index = 0; index + 1 < points.length; index++) {
    const start = points[index]!;
    const end = points[index + 1]! - 1;

    while (next < starts.length && starts[next]!.declaration.line_start <= start) {
      active.add(starts[next++]!);
    }

    const declaration = active.at(start);

    if (!declaration) continue;

    const previous = segments[segments.length - 1];

    if (previous?.declaration === declaration && previous.end + 1 === start) {
      previous.end = end;
    }

    else segments.push({ start, end, declaration });
  }

  return segments;
}

/** Первый участок, который ещё может пересекаться с диапазоном blame. */
export function firstSegmentAt(segments: DeclSegment[], line: number): number {
  let low = 0;
  let high = segments.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if (segments[middle]!.end < line) low = middle + 1;

    else high = middle;
  }

  return low;
}
