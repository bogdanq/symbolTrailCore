# Card basics

Formats: [callers](callers.md), [callees](callees.md), [find](find.md), [map](map.md), [review](review.md), [shape](shape.md), [cycles](cycles.md), [dead](dead.md).

## Requests and failures

No top-level selectors or nested `queries`. Order and duplicates are preserved; elements own their `repo` and filters. File selectors accept absolute or snapshot-root-relative paths (the root may already be `src`); `repo` is `IndexRoot.name`, not a directory name. All tools and CLI return text.

Validation precedes index access; errors name paths like `queries[1].symbol`. Missing targets use empty/not-found responses. Index-loading/uncaught failures abort the call; rendered errors/restarts affect only their element and can coexist with successes.

One call shares a SQLite read snapshot and source-read cache, without freezing files. Local schemas: `src/mcp-graph/tool-input.ts`; registrations: `src/mcp-graph/index.ts`.

## Locations and grouping

- `[1]`, `[2]` label batch elements, each owning its continuations; a single element has no extra heading.
- Two-space indentation belongs to the preceding heading. Repo headings scope sections/files; equal paths in different repos stay distinct.
- `a.js:4:10-18`: declaration at column 10 spanning inclusive lines 4–18; `a.js:4-18` omits column. Single-line declarations omit end-line suffixes. Bare numbers under files are locations, not source.
- Parent `bar:4:1-18` is an enclosing declaration, not another use; optional signatures can preserve defaults without a body. Omitted roles/names inherit from the card/group; mixed roles stay explicit.
- Counts refer to indexed sites, including separate occurrences on one line, and can exceed rows: equal leaves can pack coordinates even without snippets (`12:3 18:7 read value`). Packing only shortens text, stays within element/section/page and retains repo/file and that format's parent distinctions. Wrapped lists drop no locations. Shared rows do not prove equivalent arguments/runtime behavior. Inline snippets follow two spaces.
- `@start-end`: indexed UTF-16 call/declaration offsets, retained by some formats when current coordinates are unavailable. `12:3@100-110 12:18@115-125` gives each coordinate its own range. Multiline receivers are addressed at the name; invalid current ranges omit column.
- `binding name file:line[:column]`: a call's variable/parameter, not another call or runtime implementation proof. Repeated/already represented binding addresses are suppressed per card; cross-snapshot targets can add `repo NAME`.
- Public transitions: `page`, `open`, `restart`; internal examples may use `next`. Read [pages](pages.md) for continuations/manual `more`.

## Counts and coverage

`candidates N · union|intersection|scip · complete|partial` lists known target alternatives; `partial` leaves some declarations unresolved. This completeness is independent of selection/delivery and proves no runtime path.

`selection` / `selection "scope"` reports `total/start/shown/remaining` before grouping; cards define units. These counts describe the logical selection page, even when its text needs several delivery chunks. `complete` covers that scope/element, not source completeness, runtime coverage or executed tests. Initial map/shape also counts complete scopes; scoped replies give no overall progress. At selection `remaining 0` there is no further address page, but a content continuation can remain.

`delivery` reports `total/start/shown/remaining` in UTF-16 characters of the current logical card, with its address commands placed after the body. It is separate from indexed-row coverage. Its `line`/`column` locate the fragment within that text; an optional `source` pointer identifies the source block being continued. Follow its supplied content `page` until delivery is complete before deciding which indexed ranges still need reading.

`repos covered` counts each repo's delivered prefix including earlier pages; long lists are summarized. Counters/metadata hints add no sites. Test rows are sites; test headings alone are not. Similar gives candidates; git/issue give snapshot metadata. Errors/not-indexed and unavailable snippets do not prove completeness.

## Delivery budgets

All response text shares a 16000 UTF-16-character delivery budget per call, equally divided among elements minus header reserve, within the 64000-character transport ceiling. Addresses, source, summaries and continuations all count. A one-element continuation can deliver a larger fragment than its original batch element.

Each element first renders its full logical selection page. Oversized text is delivered through replayable content continuations; code is not discarded to fit the response. Complete lines are preferred, and a single oversized line continues by UTF-16 position without splitting a surrogate pair. Address continuations appear after the current logical page's body has been fully delivered. Multiple address commands can span the final fragments; each command stays whole. Keep the last content continuation pending until those commands are all delivered. Tool-specific overview caps and separately bounded metadata/form headings still apply.

`source file:4-7` is numbered current source. Read [source](source.md) for verification, binding discovery and line deduplication; [pages](pages.md) explains content and address continuations.

## Context markers

- `truncated`: shortened metadata or form heading; do not treat it as the complete recorded value. Source/snippet delivery does not use this marker to discard code.
- `context omitted ... reasons unavailable` in review: current source could not be verified or read; a content continuation cannot recover it.
- `response-too-large`: even delivery metadata/continuation cannot fit, or Git could not supply an oversized review diff; delivery is incomplete. Normal long code is continued instead of producing `context limited`, budget/size omissions or `addresses-only`.

