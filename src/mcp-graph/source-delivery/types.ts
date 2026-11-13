/** Происхождение реально печатаемого кода и его позиции в карточке. */
export type SourceLine = {
  absolute: string;
  file: string;
  repo?: string;
  hash: string;
  line: number;
};

export type SourceSpan = {
  start: number;
  end: number;
  lines: readonly SourceLine[];
  wholeLine: boolean;
};

export type SourceText = {
  text: string;
  sources: readonly SourceSpan[];
  tailLines: ReadonlySet<number>;
  /** Границы диапазонов исходников в полном тексте, включая их заголовки. */
  sections?: readonly Interval[];
  /** Границы групп с исходниками в порядке вывода, внутри репо и смысловой секции. */
  files?: readonly Interval[];
};

export type Interval = { start: number; end: number };

export function sourceFileKey(source: SourceLine): string {
  return JSON.stringify([source.repo, source.absolute]);
}
