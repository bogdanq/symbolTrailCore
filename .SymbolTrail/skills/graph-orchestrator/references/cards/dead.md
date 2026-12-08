# Dead card

`src` is required: an exact indexed file/folder, absolute or snapshot-root-relative; `"."` explicitly selects the root. Folders include descendants, not neighboring prefixes. Optional repo disambiguates snapshots. Unknown paths/repos are errors, never empty catalogs or whole-index fallbacks.

`src` restricts candidate locations. Indexed production consumers outside the selected folder or in other loaded snapshots still count. Test-only uses can leave candidates. The `kinds` header separates file candidates without confirmed production users, unused exports, unused import bindings and declarations without usages. A declaration used locally can still have an unused export.

The header's `uncertain N` counts candidates marked by possible usages, possible entry points or unresolved exports. `uncertain · possible N` on a row counts possible usages of that candidate. Declaration candidates include production locals, parameters and class fields. Anonymous declarations, constructors and type-declaration fields are excluded. Rows give indexed addresses and ranges.

```text
dead src/feature 81
dead prod=81 test=0
kinds file=0 export=0 import=0 decl=81
selection 0+80/81 partial
 src/feature/a.ts
  decl
   1 candidate0
```

`prod` and `kinds` count candidates across the original src/repo scope. `test` separately counts hidden test-file declaration candidates. `selection` counts candidate rows before grouping. A manual file subset narrows selection within `src` while keeping the original totals. Manual `more: "all"` restarts selection.

Source-only edits can change displayed snippets/ranges without updating indexed candidate membership. No result proves safe deletion: check possible/dynamic uses, imports, registrations and public entry points before removing candidates.
