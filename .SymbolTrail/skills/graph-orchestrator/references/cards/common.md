# Card basics

Formats: [callers](callers.md), [callees](callees.md), [find](find.md), [map](map.md), [review](review.md), [shape](shape.md), [cycles](cycles.md), [dead](dead.md).

## Requests and failures

Put selectors inside `queries` elements; no top-level selectors or nested `queries`. Order and duplicates are preserved; each element owns its `repo` and filters. File selectors accept absolute or snapshot-root-relative paths (the root may already be `src`). `repo` is `IndexRoot.name`, not a directory name. All tools and CLI return text.

`callers`/`callees` accept a declaration name or exact indexed `symbol`. Disambiguate repeated names by declaration `line`, or by exact symbol when name and line coincide. `find` uses `column` for same-line occurrences.

Validation precedes index access; errors name paths such as `queries[1].symbol`. Missing targets yield empty/not-found or tool-specific errors. Index-loading/uncaught failures abort the call; rendered errors/restarts affect only their element and can coexist with successes.

One call shares a SQLite read snapshot and source-read cache without freezing files. Local schemas: `src/mcp-graph/tool-input.ts`; registrations: `src/mcp-graph/index.ts`.

## Locations and grouping

- `[1]`, `[2]` label batch elements, each owning its continuations; single elements have no extra heading.
- One-space indentation per metadata level belongs to the preceding heading. Numbered source has no outer indentation. Repo headings scope sections/files; equal paths in different repos stay distinct.
- `a.js:4:10-18`: declaration at column 10, inclusive lines 4–18; `a.js:4-18` omits column. Single-line declarations omit end lines. Bare numbers under files are locations, not source.
- Parent `bar:4:1-18` is an enclosing declaration, not another use. Signatures may retain defaults without a body. Omitted roles/names inherit from their group; mixed roles remain explicit.
- Counts are indexed sites, including separate occurrences on one line. Coordinate packing (`12:3 18:7 read value`) can reduce rows without snippets, but drops no locations and preserves element/section/page, repo/file and format-specific parent boundaries. Shared rows do not prove equivalent arguments or behavior. Inline snippets follow one service space; their text stays unchanged.
- `@start-end`: indexed UTF-16 call/declaration offsets, retained by some formats when current coordinates are unavailable. In `12:3@100-110 12:18@115-125` each coordinate owns its range. Multiline receivers use the name's location; invalid current ranges omit column.
- `binding name file:line[:column]` is a variable/parameter, not another call or implementation proof. Repeated/already represented addresses are suppressed per card; cross-snapshot targets can add `repo NAME`.
- Public transitions are `page`, `open`, `restart`; internal examples may use `next`. Their protocol is in [pages](pages.md).

Service fields are separated by one space, without trailing service whitespace. Files, parent groups and sections are separated by one blank line. Compacting separators does not rewrite signatures, snippets, source or raw diff.

## Counts and coverage

`candidates N · union|intersection|scip · complete|partial` lists possible targets; `partial` means unresolved declarations remain. This completeness is independent of selection/delivery. Opening a candidate does not confirm the originating relation or runtime path.

`selection 0+40/123 partial` means start=0, shown=40, total=123, remaining=83 before visual grouping. Named scopes use `selection "scope" 0+40/123 partial`. Completed summaries are omitted independently for each section and batch element. Initial map/shape keep aggregate partial coverage while scopes remain unfinished. Address completeness is independent of content delivery and target-candidate completeness; content tails can remain after address paging ends.

`delivery` reports `total/start/shown/remaining` in UTF-16 characters of the logical card, independently of selected sites. Its `line`/`column` locate the fragment; an optional `source` pointer identifies a continued block. `delivery.shown` is the exact fragment length after the summary, excluding the following command. Address commands follow the body. Follow [pages](pages.md) for required tails.

`repos covered` counts each repo's delivered prefix across pages; long lists are summarized. Counters/metadata add no sites. Test rows are sites; headings alone are not. Similar gives candidates; git/issue give snapshot metadata. Errors/not-indexed and unavailable snippets do not prove completeness.

## Delivery budgets and markers

All text, including addresses, code, summaries and continuations, shares 16000 UTF-16 characters per call, equally divided among elements minus header reserve, within the 64000-character transport ceiling. One-element continuations can deliver larger fragments than their original batch elements. Long code continues instead of being discarded; method-specific overview caps and metadata/form-heading limits still apply.

- `truncated`: shortened metadata/form heading, not the complete recorded value. Source/snippets are not discarded with this marker.
- `context omitted ... reasons unavailable` in review: current source could not be verified/read; content continuation cannot recover it.
- `response-too-large`: delivery metadata/continuation cannot fit, or Git could not supply an oversized review diff. Delivery is incomplete. Normal long code continues rather than producing `context limited`, budget/size omissions or `addresses-only`.

## Source delivery

Tool-specific body selection stays in each card.

`[SOURCE] b.js` introduces numbered current lines under the current repository scope. Each row is a number, one service space and the original source line, with no outer indentation. Original code indentation and trailing whitespace stay unchanged. Fully numbered ranges omit redundant range headings; content-tail pointers retain file/range and fragment positions. Callers/callees/review can supply full function/method/class bodies. Blocks require matching current declaration identity/spans; addresses can remain indexed when current source cannot be verified.

Only delivered text establishes coverage. Source headers identify files; numbered rows carry delivered coverage and can contain sparse ranges. Split lines remain incomplete until continued.

Shown source is remembered until the MCP session ends; `context already delivered` means reuse prior text. `more: "all"` does not reset coverage; file edits invalidate that file's coverage.

Bodies, binding statements and snippets have no per-item or per-card code cap; large text uses content tails. Fragments can split blocks or long lines; delivery positions and source pointers locate them. Follow needed tails before reading those ranges from disk.

Bindings can include used ES import/reexport statements, external variables, registries and aliases. Discovery stops after 6 hops / 16 selections per body, at ambiguous/namespace bindings or unresolved module paths. Complete delivery covers selected context, not undiscovered bindings; supplied statements prove neither runtime dispatch nor complete value flow.
