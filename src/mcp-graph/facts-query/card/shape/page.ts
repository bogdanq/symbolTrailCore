/** Общая страница учитывает префиксы всех форм; адресная область остаётся точной. */
import type { QuerySource } from "../../../types.ts";
import {
  cardContinuation,
  cardSelectionSummary,
  selectCardPage,
} from "../shared/continuation.ts";
import { limitOf } from "../shared/limits.ts";
import { repoFileKey } from "../shared/repo.ts";
import type { ShapeArgs } from "./args.ts";
import { formLabel, formScope } from "./form.ts";
import type { ShapeModel } from "./model.ts";
import { shapeProgress } from "./progress.ts";
import { shapeSelection } from "./selection.ts";

export type { FormPage } from "./progress.ts";

export function loadShapePage(
  src: QuerySource,
  args: ShapeArgs,
  model: ShapeModel,
) {
  const cap = limitOf(src, "SHAPE_FORM_LINES");
  const more = args.more?.trim();

  const { forms, rows, scoped, named, limit, scope } = shapeSelection(
    args,
    model.forms,
    cap,
  );

  const page = selectCardPage(
    src,
    "shape",
    args,
    rows,
    limit,
    scope,
  );

  const { sections, pending, covered, coverage } = shapeProgress(
    forms,
    rows,
    page,
    cap === 0 && !more,
  );

  if (!scoped && pending.length === 1) {
    const form = pending[0]!;

    page.tail = cardContinuation(
      src,
      "shape",
      args,
      form.sites,
      covered.get(form) ?? 0,
      formScope(form.form),
    );
  }

  if (scoped && forms[0]) {
    page.summary = cardSelectionSummary(
      rows,
      page.start,
      page.sites.length,
      formLabel(forms[0].form),
    );
  }

  return {
    ...page,
    sections,
    coverage: scoped ? undefined : coverage,
    scoped,
    total:
      args.form !== undefined
        ? named.reduce((sum, form) => sum + form.sites.length, 0)
        : model.total,
    files:
      args.form !== undefined
        ? new Set(named.flatMap((form) => form.sites.map(repoFileKey))).size
        : model.files,
  };
}
