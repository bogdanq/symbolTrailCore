# Find points

`find({ queries: [{ name: "foo" }] })`

Select by `name`, `q`, `issue`, `sha`, or `file` + `line`; `column` refines the last form. Explicit file/repo selectors override embedded q selectors. First name/ordinary-q lists keep 40 points; issue/sha and q containing todo/deprecated/issue use annotated lists capped at 200. File+line bypasses these overview caps. Ranking precedes paging; name searches prioritize declarations. A manual `more` file subset stays inside the original search; subsequent page tokens preserve it.

Issue/sha/todo searches can fold local variables/parameters and anonymous descendants, including named declarations below an anonymous ancestor, to a named enclosing host. Named nested functions outside anonymous ancestry stay distinct. At most eight keyword-bearing local hits are kept per host; above that threshold all of those hits collapse to the host. `raw: true` bypasses this semantic folding while preserving search limits/selectors. Coordinate packing still retains every selected point and does not compare argument forms. Manual `all` alone retains semantic folding.

A single non-annotated declaration without raw/column/more may open callers automatically. Its response and continuation use the [callers](callers.md) format/method, bound to the resolved address/publication. Explicit column or raw keeps a points list.

A selected usage can show `candidates` with supplied `open` commands; use `column` to distinguish same-line occurrences.

Read [basics](common.md) for unfamiliar notation/shared budgets. `points` counts selected locations and repo/file pairs, not a symbol's complete consumers.

```text
points 3 · 1 files
selection · total 3 · start 0 · shown 3 · remaining 0 · complete
  a.js
    decl
      1:10-3 4:10-6
    10:3 call foo bar:8:10-12
```

For name searches the queried name can be omitted from leaves. `decl`/`call` are roles; bar identifies the enclosing declaration, shown inline for a single call. A single file hit is explicit: `a.js:3 decl foo`.

List declarations and addressed parents add end lines when available, without implementation bodies. If the selection opens callers, its bounded consumer `source` blocks follow the callers format.

Annotated point lists retain symbol names. Issue rows can include source text; commit rows include names without snippets, with author/date/message above files.

A `grouping · raw N · points M` note means original hits were folded into displayed points: complete then describes grouped points, not all raw addresses. Follow the supplied `open` to inspect the original hits.

Empty results retain no-name/no-semantic/no-issue; an empty semantic result is not evidence of absent code.

Freshness follows the returned format/branch: a callers card uses callers' page rendering; annotated lists attach source snippets when requested by their selector. Hits/coordinates remain indexed, and other list branches do not guarantee a fresh snippet. Read current source when the text determines a conclusion.
