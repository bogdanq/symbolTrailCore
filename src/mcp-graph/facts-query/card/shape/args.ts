import { formLabel } from "./form.ts";

export type ShapeArgs = {
  name: string;
  argsCount?: number;
  object?: string;
  isNew?: boolean;
  /** Точный заголовок формы (`foo(a)`). Нет совпадения — пустая карточка. */
  form?: string;
  file?: string;
  repo?: string;
  more?: string;
};

export function filterLine(args: ShapeArgs): string | undefined {
  const parts: string[] = [];
  const form = args.form;

  if (args.argsCount != null) parts.push(`argsCount ${args.argsCount}`);

  if (args.object != null) parts.push(`object ${args.object}`);

  if (args.isNew != null) parts.push(`isNew ${args.isNew}`);

  if (form != null) parts.push(`form ${formLabel(form)}`);

  if (args.file != null) parts.push(`file ${args.file}`);

  return parts.length ? parts.join(" · ") : undefined;
}
