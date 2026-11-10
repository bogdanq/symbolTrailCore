/** Записанная форма задаёт выборку; текст текущего вызова служит только контекстом. */
import { createHash } from "node:crypto";
import type { FactSite } from "../../../types.ts";
import { calleeText } from "../shared/lines.ts";

const FORM_CHARS = 240;

export function formScope(form: string): string {
  return createHash("sha256").update(form).digest("hex");
}

export function formLabel(form: string): string {
  return form.length > FORM_CHARS
    ? form.slice(0, FORM_CHARS) + "… (truncated)"
    : form;
}

/** Сниппет из одного вызова точнее пустых args: `foo(a)` не становится `foo()`. */
export function shapeForm(site: FactSite, snippet: string | undefined): string {
  const recorded = calleeText(site, true);
  const text = snippet?.trim().replace(/;$/, "") ?? "";

  if (!text || text === recorded || text.includes(";")) return recorded;

  const head = calleeText(site, false);

  if (!text.startsWith(`${head}(`) || !text.endsWith(")")) return recorded;

  return text;
}
