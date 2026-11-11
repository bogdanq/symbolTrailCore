# Dead card

`src` is required: an exact indexed file or folder path, absolute or snapshot-root-relative. Folders include descendants, not neighboring path prefixes. `repo` optionally selects a snapshot when paths overlap. No `file`, `symbol`, line or column selectors. There is no implicit whole-repository search; use an explicit `src` such as `"."` for the root.

`src` restricts candidate declarations, not their consumers: uses outside the selected folder and in other snapshots still count. An unknown path or repository is an error, not an empty catalog or a fallback to the whole index.

Catalog rows are production declarations with no confirmed indexed production uses, including locals, parameters and class fields. Test-only uses leave them candidates. Test-file declarations are counted but excluded from display. Anonymous function/class/type/object declarations, constructors and type-declaration fields are skipped.

The first page selects up to 80 declarations before grouping. Catalog excerpt (middle rows omitted; schematic cursor, copy the actual returned call):

```text
dead src/feature  81
dead prod 81 · test 0
selection · total 81 · start 0 · shown 80 · remaining 1 · partial
  src/feature/a.ts
    decl
      1 candidate0
      2 candidate1
page dead({ queries: [{ src: "src/feature", more: "<opaque cursor>" }] })
```

`dead prod N · test M` counts candidate declarations in the original `src`/`repo` scope, including test declarations omitted from display in M. `selection` counts selected displayable declarations before grouping; it can shrink after a manual file subset without changing the original prod/test totals. `shown 80` counts declarations, not files or printed lines. Names and declaration ranges remain on catalog leaves: `1 candidate0` identifies the declaration without source; a single hit is explicit, e.g. `src/feature/a.ts:3 decl qux`.

Possible uses are separate from confirmed prod/test counts. A candidate with possible uses is marked `uncertain · possible N`, including when it also has confirmed test-only uses. The header's `uncertain N · possible usages exist` counts marked candidate declarations, not usage places. Dead adds no implementation body blocks.

Copy returned `page` calls unchanged: they retain `src`, optional `repo` and the opaque `more` cursor. Manual `more: "all"` starts from the beginning; a manual file subset stays inside the selected `src`. Long text continues through content tails without dropping selected items. `selection ... remaining 0` can still have a content continuation; finish its supplied `page` before treating delivery as complete. See [pages](pages.md) for the shared continuation protocol and [basics](common.md) for coordinates and grouping.

Indexed relationships are cached separately from presentation. Only selected places load current snippets without mutating the model. Source-only edits can change snippets and available ranges without changing indexed candidate membership; a pending content cursor detects changed rendered text and requires a restart. Repeating a query does not reindex the source.

No result proves safe deletion. Check dynamic registrations, imports and public entry points before removing candidates.
