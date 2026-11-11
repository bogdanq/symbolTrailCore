# Find points

Select by `name`, `q`, `issue`, `sha`, or `file` + `line`; `column` refines the last form. Explicit file/repo override q selectors. Name/ordinary-q overviews cap at 40 points; issue/sha and q containing todo/deprecated/issue use annotated lists capped at 200. File+line bypasses these caps. Ranking precedes paging; name searches prioritize declarations. Manual `more` file subsets stay within the search and persist in page tokens.

Issue/sha/todo searches can fold locals/parameters and anonymous descendants, including named declarations below an anonymous ancestor, to a named enclosing host. Named nested functions outside anonymous ancestry stay distinct. Hosts keep at most eight keyword-bearing local hits; above that threshold all those hits collapse to the host. `raw: true` bypasses semantic folding, preserving limits/selectors. Coordinate packing retains every selected point without comparing argument forms. Manual `all` retains folding.

A single non-annotated declaration without raw/column/more may auto-open [callers](callers.md), bound to the resolved address/publication. Interpret that format; copy supplied continuations unchanged, since their method can remain `find`. Explicit column or raw keeps a points list.

Selected usages can show target `candidates`.

`points` counts selected locations and repo/file pairs, not a symbol's complete consumers.

```text
points 4 · 1 files
selection · total 4 · start 0 · shown 4 · remaining 0 · complete
  a.js
    decl
      1:10-3 4:10-6
    call
      bar:8:10-12
        10:3 11:3
```

For name searches the queried name can be omitted from leaves. `decl`/`call` are roles; bar identifies the enclosing declaration, shown inline for a single call. A single file hit is explicit: `a.js:3 decl foo`.

List declarations and addressed parents show available end lines without bodies. Auto-opened callers can supply consumer `source` blocks.

Annotated point lists retain symbol names. Issue rows can include source text; commit rows include names without snippets, with author/date/message above files.

`grouping · raw N · points M` means hits were folded: complete covers grouped points, not all raw addresses. Follow the supplied `open` to inspect original hits.

Empty results retain no-name/no-semantic/no-issue; an empty semantic result is not evidence of absent code.

Freshness follows the returned branch: callers uses callers' page rendering; annotated lists attach snippets when requested by their selector. Hits/coordinates remain indexed; other list branches do not guarantee fresh snippets. Read missing current source when its text determines a conclusion.
