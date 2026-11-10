# Dead card

`dead({ queries: [{}] })`

No line/column input. Without symbol, file/repo restrict a candidate catalog, including locals/parameters. With symbol, file is required to locate an indexed declaration; an unknown declaration is an error, not a dead verdict. A manual `more` file subset stays inside the original catalog or symbol-usage selection.

Both modes initially select at most 80 items before grouping: declarations in the catalog, usage places in a symbol card. Their full snippets are delivered through content tails when necessary; there is no per-snippet/card code cap.

Read [basics](common.md) for unfamiliar notation/shared budgets. Catalog rows are production declarations with no indexed production uses. A declaration used only by tests remains a catalog candidate. Test-file declarations are excluded from the displayed catalog.

Catalog excerpt (middle rows omitted; schematic cursor, copy the actual returned call):

```text
dead  81
dead prod 81 · test 0
selection · total 81 · start 0 · shown 80 · remaining 1 · partial
  a.js
    decl
      1 candidate0
      2 candidate1
page dead({ queries: [{ more: "<opaque cursor>" }] })
```

`dead prod N · test M` counts candidate declarations in the original file/repo scope, including omitted test declarations in M. `selection` counts only the selected displayable declarations, so it can be smaller after a file subset. Names remain on catalog leaves because they differ. Without source, `1 candidate0` still identifies candidate0. A single file hit is explicit, e.g. `b.js:3 decl qux`.

Usage coordinates follow callers-style grouping within their production/test sections; catalog declarations retain separate names and ranges. Dead adds no implementation body blocks.

Possible usages are separate from prod/test counts; alone they produce `uncertain` and mark catalog entries.

A symbol card says live/dead/uncertain, then production/test counts and usage places. Liveness and prod/test counts include every supported indexed usage role in the full original selection, including later pages and places outside a more-file subset. Thus a test-only use makes the symbol live although it remains a production catalog candidate. `selection` counts selected usage places; file call counts describe the displayed page. `test N call` counts only calls on the displayed page; test reads/types still appear and contribute to the full test count.

Both modes cache indexed relationships separately from presentation. Only selected places load current snippets, without mutating the model. Source-only edits can change snippets and available ranges without changing indexed liveness or address-cursor membership; a pending content cursor detects the changed rendered text and requires a restart.

Unused anonymous function/class/type declarations, constructors and fields of type declarations are skipped; unused parameters and class fields remain candidates. An individually requested skipped declaration with no uses produces an empty response, not a dead verdict. A missing/ambiguous address is an error; a valid declaration without indexed uses is a static dead candidate. None of these results proves safe deletion: check dynamic registrations, imports and public entry points before removing code.
