# Map card

`map({ queries: [{ prefix: "src/a", repo: "web" }] })`

Select by `prefix` or `q`. Prefix is an indexed file or folder prefix relative to the snapshot root, not an absolute filesystem path. A nonempty prefix takes precedence. Q selects an area from production declaration hits; no suitable data yields `no-semantic`. Explicit repo overrides repo inside q. File/lang inside q constrain the search that chooses the area; the overview then covers that area.

First-page limits count rows across repositories: doors 16, neighbors 20, inside 150, hotspot 10. Each unfinished section owns a separate page tail. A section continuation selects all remaining rows in that section; the shared response budget splits oversized text into content continuations. Continue every required section independently. Its token pins the resolved area without rerunning semantic search, including after cache expiry/backend restart. Manual `all` starts all sections without row caps, subject to the shared response budget. Legacy section offsets such as `doors 16` are accepted; other manual `more` values are invalid.

Read [basics](common.md) for unfamiliar notation/shared budgets. Sections contain overview rows. `selection "doors"` counts the selected section across repositories before grouping; `doors 1 of 1` is shown/total for one repository on this page. Overall complete refers to the four overview sections. Completeness covers the overview rows. Within the overview sections, an explicit repo is shown in the card header rather than repeated in section headings; transitions retain it.

Example response (all scopes complete; first-door transition included):

```text
map src/a  repo web
selection · complete (4/4 scopes complete)
selection "doors" · total 2 · start 0 · shown 2 · remaining 0 · complete
selection "neighbors" · total 1 · start 0 · shown 1 · remaining 0 · complete
selection "inside" · total 2 · start 0 · shown 2 · remaining 0 · complete

doors 2 of 2
  src/a/a.js
    10 foo   fanIn 4
    20 bar   fanIn 3

neighbors 1 of 1
  ← src/b   2

inside 2 of 2
  src/a/a.js
    20 bar   fanIn 1
    10 foo   fanIn 1

open callers({ queries: [{ file: "src/a/a.js", symbol: "foo", repo: "web" }] })
```

Doors identify declarations targeted by recorded production calls from outside the area; their fanIn counts those calls. A barrel points to the declaration file. Inside lists declarations targeted by production calls from within the area, with that separate fanIn. Consecutive selected rows from one file can share its path heading within one repo/section/page, only when the result is shorter. The `line name fanIn` leaves retain their order and each counts as one overview row. These sections omit declarations without such calls; anonymous declarations retain their line.

Repository groups in doors and inside identify the declaration's repository. An explicit repo restricts the declaration area, while production calls from other loaded repositories still contribute to doors. Without repo, the area includes matching paths in every loaded repository; a call between two such paths contributes to inside at its actual target declaration.

Same-named declarations in one file retain separate indexed identities and separate fanIn counts. The first-door transition keeps a disambiguating declaration line, or its exact indexed symbol when declarations share both name and line; copy that transition unchanged.

Neighbors aggregate incoming/outgoing file import and reexport edges to neighboring areas, including test files on either end of an edge in every repository. The number counts recorded file edges, not runtime calls. Hotspot rows identify production files by distinct recorded blame shas; they are neither declarations nor runtime hot paths. Missing sections do not prove the absence of an area or relationship.

Only an initial overview includes the optional from/also search hints and an open callers transition to the first door, retaining its repo and an anonymous declaration's line. A section reply has no first-door transition or other sections' banners. Map adds no source bodies or snippets.
