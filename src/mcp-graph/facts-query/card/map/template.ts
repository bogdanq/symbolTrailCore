/** Порядок блоков map: обзор области или продолжение одной секции. */
import {
  cardLines,
  separatedBlocks,
  type CardTemplate,
} from "../shared/template.ts";
import type { AlsoFolder } from "./query.ts";
import type { AreaRow } from "./model.ts";
import { groupByKey } from "../shared/grouping.ts";

type MapTemplateInput = {
  kind: "overview" | "section";
  area: string;
  repo?: string;
  from?: string;
  also?: AlsoFolder;
  coverage?: string;
  summaries: string[];
  body: string[];
  open?: string;
  tails: string[];
};

export const mapTemplate: CardTemplate<MapTemplateInput> = {
  render(input) {
    const overview = input.kind === "overview";
    const header = [`map ${input.area}`];

    if (input.from && overview)
      header.push(`from ${JSON.stringify(input.from)}`);

    if (input.repo) header.push(`repo ${input.repo}`);

    const also =
      input.also && overview
        ? `also ${input.also.folder || "/"}  ${input.also.count}`
        : undefined;

    const heading = cardLines(
      header.join("  "),
      input.coverage,
      also,
      input.summaries,
    );

    return separatedBlocks(
      heading,
      input.body,
      input.open ? [input.open] : [],
      input.tails,
    );
  },
};

/** Группируются только соседние объявления файла и только при сокращении текста. */
export function mapDeclarationLines(rows: AreaRow[], indent: number): string[] {
  const lines: string[] = [];

  const groups = groupByKey(
    rows,
    (row) => row.declaration?.file ?? row,
    { adjacent: true },
  );

  for (const { items } of groups) {
    const row = items[0];

    if (!row) continue;

    if (!row.declaration) {
      for (const entry of items) lines.push(`  ${entry.text}`);

      continue;
    }

    const declarations = items.flatMap(({ declaration }) =>
      declaration ? [declaration] : [],
    );

    const plain = items.map((entry) => `  ${entry.text}`);

    const grouped = [
      `  ${row.declaration.file}`,
      ...declarations.map(
        (declaration) =>
          `    ${declaration.line} ${declaration.name}   fanIn ${declaration.fanIn}`,
      ),
    ];

    const groupedSize = grouped.reduce(
      (size, line) => size + line.length + indent,
      Math.max(0, grouped.length - 1),
    );

    const plainSize = plain.reduce(
      (size, line) => size + line.length + indent,
      Math.max(0, plain.length - 1),
    );

    const shorter = declarations.length > 1 && groupedSize < plainSize;

    for (const line of shorter ? grouped : plain) lines.push(line);
  }

  return lines;
}
