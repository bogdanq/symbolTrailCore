# Cycles card

Default scope lists import/reexport file-cycle edges. `repo` selects a snapshot; `file` selects its entire strongly connected component, including edges between other files. `scope: "repo"` lists global cross-snapshot cycles and ignores file/repo filters.

File edges are deduplicated by source, target and kind, retaining the first source line; counts cover retained edges. In `a.js:4 → b.js` or grouped target headings, numbers are source lines, not additional files. Cross-snapshot targets retain repo identity.

`cycles repo N` counts repository edges in strongly connected components; `web → ui` is a repository edge. Repos without a return path are excluded. There are no indexed-item pages or manual `more`; long output uses supplied content continuations. A cycle alone does not establish runtime failure.
