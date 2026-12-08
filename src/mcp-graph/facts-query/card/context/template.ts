/** Представление каталога объявлений файла. */
import type { CardTemplate } from "../shared/template.ts";

type ContextFileInput = {
  file: string;
  repo?: string;
  total: number;
  summary: string;
  declarations: readonly string[];
  tail?: string;
};

export const contextFileTemplate: CardTemplate<ContextFileInput> = {
  render: (input) => [
    `${input.file}${input.repo ? ` repo ${input.repo}` : ""} decls=${input.total}`,
    input.summary || undefined,
    input.declarations,
    input.tail || undefined,
  ],
};
