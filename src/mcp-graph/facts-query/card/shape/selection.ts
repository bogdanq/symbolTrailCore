/** Выбор точной формы и порядка адресных строк до пагинации. */
import { ContinuationError, readContinuation } from "../shared/continuation.ts";
import type { ShapeArgs } from "./args.ts";
import { formScope } from "./form.ts";
import type { CallForm } from "./model.ts";

export function shapeSelection(
  args: ShapeArgs,
  allForms: CallForm[],
  cap: number,
) {
  const exact = args.form;

  const named =
    exact !== undefined
      ? allForms.filter((row) => row.form === exact)
      : allForms;

  const cursor = readContinuation(args.more);
  const more = args.more?.trim();
  const key = cursor ? cursor.key : more && more !== "all" ? more : undefined;

  const forms = key
    ? named.filter((row) =>
        cursor ? formScope(row.form) === key : row.form === key,
      )
    : named;

  if (cursor && !forms.length) throw new ContinuationError("changed");

  const scoped = key !== undefined || exact !== undefined;

  const overview = scoped
    ? []
    : forms.flatMap((row) => row.sites.slice(0, cap));

  const rows = scoped
    ? forms.flatMap((row) => row.sites)
    : overview.concat(forms.flatMap((row) => row.sites.slice(cap)));

  return {
    named,
    forms,
    scoped,
    rows,
    limit: cursor || more ? Infinity : scoped ? cap : overview.length,
    scope: scoped && forms[0] ? formScope(forms[0].form) : undefined,
  };
}
