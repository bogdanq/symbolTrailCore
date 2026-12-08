# Find points

Select by `name`, semantic `q`, `issue`, `sha`, or `file` + `line` (optional `column`). Explicit file/repo override q selectors. Name/q overviews and annotated issue/sha/todo results have different limits; file+line bypasses those caps. Ranking precedes paging; name searches prioritize declarations. Manual `more` file subsets stay within the search and persist in pages.

A successful search returns a points list, including a single declaration or occurrence. Use [context](context.md) with the selected address to inspect its relationships. An ambiguous usage can list candidates with `open context(...)` commands. Copy the complete command to inspect a candidate, including its opaque selection. Text continuations can still call `find`. Follow a transition when it addresses a missing fact.

`points` counts selected locations and repo/file pairs. Declaration and parent ranges give addresses for source reads.

```text
points=2 files=1
 a.js
  call
   bar:8:10-12
    10:3 11:3
```

The two calls belong to enclosing bar; leaves can inherit the queried name. Annotated results retain names; issue rows may include source, while commit rows carry names plus author/date/message metadata.

Issue/sha/todo results can fold locals/parameters and descendants of anonymous declarations into named hosts. `grouping raw=N points=M` means complete covers grouped points, not every original address. Use supplied `open` for original hits or `raw: true` to bypass folding while preserving limits/selectors. Manual `all` retains folding.

`no-semantic` does not prove absent code. Point lists do not guarantee current snippets; read missing current source when its text determines the conclusion.
