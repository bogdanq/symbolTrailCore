# Find points

Select by `name`, semantic `q`, `issue`, `sha`, or `file` + `line` (optional `column`). Explicit file/repo override q selectors. Name/q overviews and annotated issue/sha/todo results have different limits; file+line bypasses those caps. Ranking precedes paging; name searches prioritize declarations. Manual `more` file subsets stay within the search and persist in pages.

A single non-annotated declaration without raw/column/more may auto-open [callers](callers.md). Load that card for the returned format; continuations can still call `find`. Explicit column or raw keeps a points list. Selected usages can show target candidates.

`points` counts selected locations and repo/file pairs, not complete consumers of a symbol. Declaration/parent ranges are addresses without bodies; auto-opened callers can supply enclosing source.

```text
points=2 files=1
 a.js
  call
   bar:8:10-12
    10:3 11:3
```

The two calls belong to enclosing bar; leaves can inherit the queried name. Annotated results retain names; issue rows may include source, while commit rows carry names plus author/date/message metadata.

Issue/sha/todo results can fold locals/parameters and descendants of anonymous declarations into named hosts. `grouping raw=N points=M` means complete covers grouped points, not every original address. Use supplied `open` for original hits or `raw: true` to bypass folding while preserving limits/selectors. Manual `all` retains folding.

An empty semantic result (`no-semantic`) does not prove absent code. Locations stay indexed. Freshness follows the returned branch: callers rereads its site snippets; ordinary point lists do not guarantee current snippets. Read missing current source when its text determines the conclusion.
