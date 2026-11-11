# Map card

Select by snapshot-root-relative file/folder `prefix` or `q`; a nonempty prefix wins. Q chooses an area from production declaration hits; no suitable data yields `no-semantic`. Explicit repo overrides repo inside q. File/lang inside q constrain area selection, not the resulting area's overview.

First-page row caps across repositories: doors 16, neighbors 20, inside 150, hotspot 10. Each unfinished section has its own page tail; continue required sections independently. A section page selects all remaining rows. Its token pins the resolved area across cache expiry/backend restart without rerunning semantic search. Manual `all` starts all sections without row caps. Legacy offsets such as `doors 16` are accepted; other manual `more` values are invalid.

Sections contain overview rows. `selection "doors"` counts the section across repositories before grouping; `doors 1 of 1` is shown/total for one repository on this page. Overall complete covers the four overview sections' rows. An explicit repo appears in the card header rather than section headings; transitions retain it.

Example response (all scopes complete; first-door transition included):

The ranked doors are `a.js/foo` (4), `b.js/baz` (3), `a.js/bar` (2).

```text
map src/a  repo web
selection · complete (4/4 scopes complete)
selection "doors" · total 3 · start 0 · shown 3 · remaining 0 · complete
selection "neighbors" · total 1 · start 0 · shown 1 · remaining 0 · complete
selection "inside" · total 2 · start 0 · shown 2 · remaining 0 · complete

doors 3 of 3
  src/a/a.js
    10-18 foo   fanIn 4
    20-28 bar   fanIn 2
  baz   src/a/b.js:30-38   fanIn 3

neighbors 1 of 1
  ← src/b   2

inside 2 of 2
  src/a/a.js
    20-28 bar   fanIn 1
    10-18 foo   fanIn 1

open callers({ queries: [{ file: "src/a/a.js", symbol: "foo", repo: "web" }] })
```

Doors/inside list declarations targeted by production calls from outside/inside the area; fanIn counts the respective calls. A barrel points to the declaration file. Declarations without such calls are omitted; anonymous declarations retain their line. All selected rows of one file share a heading within one repo/section/page, in first-file and per-file order. Available declaration ends are retained. Each declaration leaf counts as one overview row.

Doors/inside groups name the target's repo. Explicit repo limits the target area; production calls from other loaded repos still contribute to doors. Without repo, matching paths across loaded repos form one area, so calls between them count as inside. Same-named declarations keep separate identities and fanIn counts.

Neighbors aggregate incoming/outgoing file import/reexport edges to neighboring areas, including test files and other repositories. Counts are file edges, not runtime calls. Hotspots rank production files by distinct blame shas, not runtime activity. Missing sections do not prove absence of an area or relationship.

Only the initial overview includes optional from/also search hints and an open callers transition to the first door, retaining `repo` and a disambiguating `line` or exact `symbol`. Section replies omit that transition and other sections' banners. Map adds no source bodies or snippets.
