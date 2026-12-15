# Find points

Select by exact `name`, `file` + `line` (optional `column`), `issue` or full commit `sha`. Use semantic `q` only if vectors are already known to exist and no better selector exists. Explicit file/repo override q selectors. Name/q overviews and annotated issue/sha/todo results have different limits; file+line bypasses those caps. Ranking precedes paging; name searches prioritize declarations. Manual `more` file subsets stay within the search and persist in pages.

`points` counts selected locations and repo/file pairs, even for one result. Stop at the address for location questions. For a local condition or missing type, read only the relevant lines. To compare callers, request incoming [context](context.md) on the declaration. For an unresolved call, request outgoing links on the enclosing function. Resolve a key or alias to its implementation before tracing calls. An ambiguous usage can list candidates with `open context(...)` commands. Copy the complete command including its opaque selection when the candidate matters. Text continuations can still call `find`.

```text
points=2 files=1
 a.js
  call
   bar:8:10-12
    10:3 11:3
```

The two calls belong to enclosing bar; leaves can inherit the queried name. Annotated results retain names; issue rows may include source, while commit rows carry names plus author/date/message metadata.

Issue/sha/todo results can fold locals/parameters and descendants of anonymous declarations into named hosts. `grouping raw=N points=M` means complete covers grouped points, not every original address. Use supplied `open` for original hits or `raw: true` to bypass folding while preserving limits/selectors. Manual `all` retains folding.

`no-semantic` does not prove absent code. Switch to a known name, position or [scoped text search](../../SKILL.md#when-direct-access-helps).
