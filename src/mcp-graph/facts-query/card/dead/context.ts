/** Заголовок и адресные строки страницы; размер ответа ограничивает общий слой доставки. */
import { renderCardTemplate } from "../shared/template.ts";
import type { DeadArgs, DeadModel } from "./model.ts";
import { deadTemplate } from "./template.ts";

type DeadPage = {
  summary: string;
  tail?: string;
};

export function deadHeader(args: DeadArgs, model: DeadModel): string[] {
  const { prod, test } = model.counts;

  return [
    `dead ${args.src} ${prod}`,
    `dead prod=${prod} test=${test}`,
    `kinds file=${model.kinds.file} export=${model.kinds.export} import=${model.kinds.import} decl=${model.kinds.decl}`,
    ...(model.uncertain
      ? [`uncertain ${model.uncertain} · inspect candidate notes`]
      : []),
  ];
}

export function renderDeadPage(
  page: DeadPage,
  header: string[],
  rows: string[],
): string {
  return renderCardTemplate(deadTemplate, {
    header,
    selection: page.summary,
    rows,
    continuation: page.tail,
  });
}
