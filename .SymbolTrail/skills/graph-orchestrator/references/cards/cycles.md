# Cycles card

`cycles({ queries: [{}] })`

Default scope lists file-cycle edges. `repo` selects a snapshot for file-cycle detection; `file` selects its containing strongly connected component, including edges of other files in that component. `scope: "repo"` lists global cycles between snapshots; in that mode `file` and `repo` are accepted but do not filter the result. There are no indexed-row pages or manual `more` selectors. Large output uses the common content continuation; copy its supplied opaque `more` unchanged.

Read [basics](common.md) for unfamiliar notation/shared budgets. File edges are deduplicated by source file, target file and edge kind, retaining the first source line; the count refers to those retained edges.

```text
cycles 5
  a.js
    → b.js
      1 3
    4 → c.js
  b.js:7 → a.js
  c.js:9 → a.js
```

A number before an arrow, or beneath a target heading, is the retained edge's source line. Repeated targets share a heading; an exact coordinate list beneath it identifies separate import edges to that target, retaining the source/target repositories. `repo ui` scopes targets in another snapshot; a single cross-snapshot arrow can retain repo on the row.

For repo scope, `cycles repo N` counts repository edges in strongly connected components; rows are `web → ui`, not file locations. A repository with no return path is excluded. A detected cycle alone does not establish a runtime failure.
