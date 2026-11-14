# Dead card

`src` is required: an exact indexed file/folder, absolute or snapshot-root-relative; `"."` explicitly selects the root. Folders include descendants, not neighboring prefixes. Optional repo disambiguates snapshots. Unknown paths/repos are errors, never empty catalogs or whole-index fallbacks.

`src` restricts candidate declarations, not their consumers: production uses outside the folder or in other snapshots still count. Candidates have no confirmed indexed production uses; test-only uses do not remove them. Possible uses remain separate, marked `uncertain · possible N` even alongside confirmed tests. The header's `uncertain N` counts candidates, not usage sites.

The catalog includes production locals, parameters and class fields; skips anonymous declarations, constructors and type-declaration fields. Test-file declarations are counted but not displayed. Dead supplies declaration addresses/ranges, not implementation bodies.

```text
dead src/feature 81
dead prod=81 test=0
selection 0+80/81 partial
 src/feature/a.ts
  decl
   1 candidate0
```

`dead prod=N test=M` counts candidates in the original src/repo scope, including undisplayed test declarations in M. `selection` counts displayable declarations before grouping, not files or printed lines; a manual file subset can shrink it without changing prod/test totals. Manual `more: "all"` restarts selection; manual file subsets stay within src. Use common continuation rules to complete needed text and addresses.

Source-only edits can change displayed snippets/ranges without updating indexed candidate membership. No result proves safe deletion: check possible/dynamic uses, imports, registrations and public entry points before removing candidates.
