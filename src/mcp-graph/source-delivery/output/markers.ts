/** Декодирование служебных меток в позиции исходников и секций. */
import type { Interval, SourceSpan, SourceText } from "../types.ts";

export type OutputMark =
  | ({ kind: "source" } & Pick<SourceSpan, "lines" | "wholeLine">)
  | { kind: "section" }
  | { kind: "file" };

export function unmarkSourceOutput(
  text: string,
  prefix: string,
  descriptors: readonly OutputMark[],
): Pick<SourceText, "text" | "sources" | "sections" | "files"> {
  const pattern = new RegExp(`${prefix}(\\d+)([+-])\\0`, "g");
  const chunks: string[] = [];
  const sources: SourceSpan[] = [];
  const sections: Interval[] = [];
  const files: Interval[] = [];
  let at = 0;
  let length = 0;
  const opened = new Map<number, number>();

  for (const match of text.matchAll(pattern)) {
    const chunk = text.slice(at, match.index);
    chunks.push(chunk);
    length += chunk.length;

    const id = Number(match[1]);

    if (match[2] === "+") opened.set(id, length);

    else {
      const descriptor = descriptors[id];
      const start = opened.get(id);

      if (descriptor && start !== undefined) {
        if (descriptor.kind === "section")
          sections.push({ start, end: length });

        else if (descriptor.kind === "file") files.push({ start, end: length });

        else sources.push({
            lines: descriptor.lines,
            wholeLine: descriptor.wholeLine,
            start,
            end: length,
          });
      }

      opened.delete(id);
    }

    at = match.index + match[0].length;
  }

  chunks.push(text.slice(at));

  return { text: chunks.join(""), sources, sections, files };
}
