/** Покрытие форм и строки секций после выбора адресной страницы. */
import {
  cardSelectionSummary,
  selectionCoverage,
} from "../shared/continuation.ts";
import { formLabel } from "./form.ts";
import type { CallForm } from "./model.ts";

export type FormPage = {
  form: CallForm;
  sites: CallForm["sites"];
  summary: string;
};

export function shapeProgress(
  forms: readonly CallForm[],
  rows: CallForm["sites"],
  page: { start: number; sites: CallForm["sites"] },
  showEmpty: boolean,
) {
  const bySite = new Map<CallForm["sites"][number], CallForm>();

  for (const form of forms) {
    for (const site of form.sites) bySite.set(site, form);
  }

  const covered = new Map<CallForm, number>();
  const shown = new Map<CallForm, CallForm["sites"]>();
  const end = page.start + page.sites.length;

  for (let index = 0; index < end; index++) {
    const form = bySite.get(rows[index]!)!;
    covered.set(form, (covered.get(form) ?? 0) + 1);
  }

  for (const site of page.sites) {
    const form = bySite.get(site)!;
    const sites = shown.get(form) ?? [];
    sites.push(site);
    shown.set(form, sites);
  }

  const sections: FormPage[] = [];
  const pending: CallForm[] = [];
  const remaining: { remaining: number }[] = [];

  for (const form of forms) {
    const sites = shown.get(form) ?? [];
    const count = covered.get(form) ?? 0;
    remaining.push({ remaining: form.sites.length - count });

    if (count < form.sites.length) pending.push(form);

    if (!sites.length && !showEmpty) continue;

    sections.push({
      form,
      sites,
      summary: cardSelectionSummary(
        form.sites,
        count - sites.length,
        sites.length,
        formLabel(form.form),
      ),
    });
  }

  return {
    sections,
    pending,
    covered,
    coverage: selectionCoverage(remaining),
  };
}
