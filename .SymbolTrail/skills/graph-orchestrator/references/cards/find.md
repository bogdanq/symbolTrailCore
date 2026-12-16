# Find points

Select by exact `name`, `file` + `line` (optional `column`), `issue`, full hexadecimal commit `sha` or semantic `q`. Lines and columns are 1-based. Use `column` to distinguish same-line occurrences. Explicit file/repo override selectors in `q`. On `no-semantic`, fall back to a known name, position or scoped text search before concluding absence.

Ranking precedes paging. Name searches prioritize declarations. Name/q overviews and annotated results have different caps. File+line bypasses those caps. Manual `more` file subsets stay within the search and persist in pages.

`points` counts locations and repo/file pairs. An ambiguous usage may offer `open context(...)` commands to inspect [context](context.md). For a relevant candidate, copy its full command including the opaque selection. Text continuations can still call `find`.

```text
points=2 files=1
 a.js
  call
   bar:8:10-12
    10:3 11:3
```

These two calls belong to enclosing `bar`. Leaves can inherit the queried name. Annotated results retain names. Issue rows may include source. Commit rows carry author/date/message metadata.

Issue/sha/todo results can fold locals, parameters and descendants of anonymous declarations into named hosts. With `grouping raw=N points=M`, complete coverage applies to grouped points. For original hits use the supplied `open` or `raw: true`, which preserves limits and selectors. Manual `all` retains folding.
