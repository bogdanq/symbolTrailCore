# Card basics

## Requests

All seven tools and CLI use `{ queries: [{ ... }] }`: 1–8 selections of one method. Each element owns its selectors, `repo`, filters and continuations; order and duplicates are preserved. File paths are absolute or snapshot-root-relative (the root may already be `src`). `repo` is the snapshot's `IndexRoot.name`, not a directory name; omit it when unknown.

`callers`/`callees` accept a declaration name or exact indexed `symbol`. Disambiguate repeated names with declaration `line`, or exact symbol when name and line coincide. `find` uses `column` for same-line occurrences. Validation errors identify the element/field. Index-loading failures abort the call; rendered errors or restarts can coexist with successful elements. Missing/error results do not prove absence or completeness.

## Read locations

- `[1]`, `[2]` identify batch elements; repo/file/parent headings scope their children. Equal paths in different repos remain distinct. A parent declaration is context, not another use.
- `a.js:4:10-18` means column 10 and inclusive lines 4–18; column/end may be absent. Bare locations are addresses, not source. `@start-end` retains indexed UTF-16 offsets when shown alongside coordinates.
- Roles/names omitted from leaves inherit from their group. Packed coordinates such as `12:3 18:7 read value` are separate sites; grouping does not make their arguments or behavior equivalent. Counts are sites unless a card says otherwise, not printed rows or distinct lines.
- `binding name file:line[:column]` identifies a variable/parameter. `candidates N · … · complete|partial` lists possible targets; partial leaves unresolved declarations. Neither opening a candidate nor complete candidate delivery confirms a runtime relation.

`[SOURCE] b.js` introduces current source under the active repo. Numbered rows contain original source; sparse ranges cover only shown lines. Headers, signatures and pointers establish no body coverage; snippets cover only displayed text. Split lines remain incomplete until continued.

## Call metrics

For project declarations, `fanIn` counts incoming call sites outside the declaration's repo+file, including tests; `testCall` is their test subset. `fanOut` counts outgoing call sites in the selected body. `fragilityCallers` counts distinct repo+file pairs contributing to `fanIn`, including test files. Repeated calls count separately. Library incoming metrics count calls within the selected consumer scope, including the selecting use when in scope.

## Complete the required result

Keep three notions separate: selected indexed sites (`selection`), delivered text (`delivery`) and possible-target resolution (`candidates`). Completing any one does not complete the others or establish full dependencies/runtime behavior.

`selection "scope" 0+40/123 partial` means 40 of 123 items selected from offset 0, before visual grouping. Completed summaries disappear independently per scope/element. `delivery` gives total/start/shown/remaining UTF-16 characters; line/column and optional source pointers locate fragments. A complete address selection can still have undelivered source or commands. `repos covered` counts delivered prefixes; headings/counters add no sites, while test rows are sites.

- Copy returned `page`/`open`/`restart` calls unchanged, including method and every selector. Treat cursors as opaque. Track the latest continuation independently per unfinished scope; following one does not invalidate others.
- `page` continues text or indexed items. Content tails precede address tails; retain the pending content continuation until required text and whole address commands arrive. Use delivery positions to join fragments; summaries are not source.
- Open `more` only when the continuation can supply evidence needed for a specific conclusion or verify completeness required by the task. Use `selection` and the `delivery` source pointer to identify what is missing. Decide separately for each batch element. A `partial` card can support a fact already shown.
- For an exhaustive claim or a claim of absence, finish the required content and address pages in the relevant scopes, including grouped hits and overview sections. Selection completeness applies to the selected representation. See the method card for grouped and raw results.
- `open` changes target/selection; follow it when needed. Supported manual `more: "all"` starts selection at the beginning, not at the current page, and does not reset delivered-source coverage. Manual subsets are method-specific.
- Cursors survive backend/cache restart with the same index; content continuations also need unchanged rendered text. On changed publication/query/selection/text, use the supplied `restart`; never mix old/new pages. For an invalid cursor without restart, rerun the original query.

## Source and freshness

Reuse delivered source for the MCP session: `context already delivered` means it is not repeated; file edits invalidate that file's coverage. Bodies and bindings can span content tails. Verified current declarations can supply signatures, ranges and bodies while links remain indexed. Watch/filegraph refreshes links; repeating queries or restarting pages does not reindex.

Bindings may include imports, reexports, aliases, external variables and registries, but discovery is bounded and can stop at ambiguity or unresolved modules. Complete delivery covers selected context, not undiscovered bindings or full value flow. Keep repo/publication boundaries and conflicting current-source/index evidence separate.

Markers:

- `truncated` shortens metadata, not source.
- `context omitted … reasons unavailable` means needed source could not be verified/read and cannot be recovered by content paging.
- `response-too-large` means incomplete delivery.

Long verified code normally continues rather than being discarded.

Batch elements share the output budget; a one-element continuation can deliver a larger fragment.
