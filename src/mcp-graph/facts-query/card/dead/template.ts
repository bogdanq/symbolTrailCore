/** Общий порядок вывода каталога кандидатов. */
import type { CardTemplate } from "../shared/template.ts";

type DeadTemplateInput = {
  header: string[];
  selection: string;
  rows: string[];
  continuation?: string;
};

export const deadTemplate: CardTemplate<DeadTemplateInput> = {
  render: (input) => [
    input.header,
    input.selection || undefined,
    input.rows,
    input.continuation || undefined,
  ],
};
