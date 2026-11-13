/** Шаблон shape сохраняет общие счётчики и покрытие форм над группами снимков. */
import type { CardTemplate } from "../shared/template.ts";
import { filterLine, type ShapeArgs } from "./args.ts";

type ShapeTemplateInput = {
  args: ShapeArgs;
  total: number;
  files: number;
  selection: string;
  coverage?: string;
  formSummaries: string[];
  forms: string[];
  continuation?: string;
};

export const shapeTemplate: CardTemplate<ShapeTemplateInput> = {
  render(input) {
    const filters = filterLine(input.args);

    return [
      `${input.args.name} calls=${input.total} files=${input.files}`,
      filters || undefined,
      input.selection || undefined,
      input.coverage || undefined,
      input.formSummaries.filter(Boolean),
      input.forms,
      input.continuation || undefined,
    ];
  },
};
