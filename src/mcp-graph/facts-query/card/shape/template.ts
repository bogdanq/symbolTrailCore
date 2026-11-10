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
      `${input.args.name}  ${input.total} calls · ${input.files} files`,
      filters || undefined,
      input.selection,
      input.coverage || undefined,
      input.formSummaries,
      input.forms,
      input.continuation || undefined,
    ];
  },
};
