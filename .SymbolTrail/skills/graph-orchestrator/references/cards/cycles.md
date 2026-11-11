# Cycles card

Default scope lists file-cycle edges. `repo` selects a snapshot; `file` selects its containing strongly connected component, including other files' edges within it. `scope: "repo"` lists global cross-snapshot cycles, accepting but ignoring `file`/`repo` filters. There are no indexed-row pages or manual `more`; long output supplies opaque content continuations.

File edges are deduplicated by source file, target file and kind, retaining the first source line; counts cover retained edges.

```text
cycles 5
  a.js
    → b.js
      1 3
    4 → c.js
  b.js:7 → a.js
  c.js:9 → a.js
```

Numbers before arrows or beneath target headings are retained edges' source lines. Repeated targets share a heading; coordinate lists identify separate import edges, preserving source/target repos. `repo ui` scopes targets in another snapshot; single cross-snapshot arrows can retain repo on the row.

In repo scope, `cycles repo N` counts repository edges in strongly connected components; rows are `web → ui`. Repositories without a return path are excluded. A cycle alone does not establish runtime failure.
