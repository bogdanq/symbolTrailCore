/** Порядок блоков map: обзор области или продолжение одной секции. */
import {
  cardLines,
  separatedBlocks,
  type CardTemplate,
} from "../shared/template.ts";
import type { AlsoFolder } from "./query.ts";
import type { AreaRow } from "./model.ts";
import { printFileGroups } from "../shared/grouping.ts";
import { formatLine, formatLoc } from "../shared/column.ts";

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
        ? `also ${input.also.folder || "/"} ${input.also.count}`
        : undefined;

    const heading = cardLines(
      header.join(" "),
      input.coverage || undefined,
      also,
      input.summaries.filter(Boolean),
    );

    return separatedBlocks(
      heading,
      input.body,
      input.open ? [input.open] : [],
      input.tails,
    );
  },
};

/** Каждый файл объединяет все выбранные объявления своей секции и снимка. */
export function mapDeclarationLines(rows: AreaRow[]): string[] {
  const declarations = rows.flatMap(({ declaration }) =>
    declaration ? [declaration] : [],
  );

  if (declarations.length !== rows.length)
    return rows.map((row) => ` ${row.text}`);

  return printFileGroups(declarations, {
    pad: 1,
    one: (declaration) => [
      `${declaration.name} ${formatLoc(
        declaration.file,
        declaration.line,
        undefined,
        declaration.endLine,
      )} fanIn=${declaration.fanIn}`,
    ],
    lines: (items) =>
      items.map(
        (declaration) =>
          `${formatLine(
            declaration.line,
            undefined,
            declaration.endLine,
          )} ${declaration.name} fanIn=${declaration.fanIn}`,
      ),
  });
}
