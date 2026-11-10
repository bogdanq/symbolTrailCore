/** Кавычки у литерала `from "x"` / `require("x")`. */
export function stripQuotes(text: string): string {
  return text.replace(/['"]/g, "");
}
