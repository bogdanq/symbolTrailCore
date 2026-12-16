# SymbolTrail output reference

## Requests

MCP and the local CLI accept `{ queries: [{ ... }] }` with 1–8 selections of one method. Each element owns its selectors, `repo`, filters and continuations. Order and duplicates are preserved. File paths are absolute or snapshot-root-relative (the root may already be `src`). Use the snapshot's `IndexRoot.name` for `repo`. Remote servers and semantic searches may require network access.

Validation errors identify the element and field. Index-loading failures abort the call. Rendered errors or restarts can coexist with successful elements. An error cannot establish absence.

## Read locations

- `[1]`, `[2]` identify batch elements. Repo/file/parent headings scope their children. Equal paths in different repos remain distinct. A parent declaration gives context without adding a use.
- `a.js:4:10-18` means column 10 and inclusive lines 4–18. Column/end may be absent. `@start-end` gives indexed UTF-16 offsets.
- Leaves inherit omitted roles and names. Packed coordinates such as `12:3 18:7 read value` are separate sites. Counts normally refer to sites. Grouping says nothing about equivalent arguments or behavior.
- `binding name file:line[:column]` identifies a variable or parameter. `candidates N · … · complete|partial` lists possible targets. Partial results leave unresolved declarations.

`[SOURCE] b.js` introduces current source under the active repo. Numbered rows cover only the displayed text. Addresses, headers and signatures alone show no body. Sparse ranges can have gaps and split lines need continuation.

## Call metrics

For project declarations, `fanIn` counts incoming calls outside the declaration's repo+file, including tests. `testCall` is their test subset. `fanOut` counts calls in the selected body. `fragilityCallers` counts distinct repo+file pairs contributing to `fanIn`, including test files. Repeated calls count separately. Library incoming metrics count calls within the selected consumer scope, including the selecting use when in scope.

## Complete the required result

Track each batch element and scope separately. Indexed sites (`selection`), rendered text (`delivery`) and possible targets (`candidates`) complete independently. None establishes runtime behavior.

- `selection "scope" 0+40/123 partial` selects 40 of 123 items from offset 0 before visual grouping. Completed summaries disappear independently. Completeness applies to the selected roles, scope and representation, which may group raw hits.
- `delivery` gives total/start/shown/remaining UTF-16 characters. Join fragments by delivery position. Line/column and source pointers locate missing text. `repos covered` counts delivered prefixes. Headings and counters add no sites. Test rows do.
- `page` continues text or indexed items. Content tails precede address tails. Even after address selection completes, text or commands can remain. Keep the latest opaque continuation per unfinished scope until required text and whole commands arrive.
- `open` changes the target or selection. Where supported, manual `more: "all"` restarts selection from the beginning while preserving delivered-source coverage. Manual subsets vary by method.
- Address cursors can survive restarts with the same publication and selection. Delivery cursors need identical rendered text and, if prior source was omitted, the saved view in the same MCP session. To resume, use a supplied `restart` and keep views separate. For an invalid cursor without one, rerun the original query.

## Source and freshness

`context already delivered` refers to this MCP session. Shell reads are invisible to MCP. Group independent missing ranges in one read. Edits invalidate that file's source coverage. Verified current signatures, ranges and bodies can coexist with older indexed links. Watch/filegraph refreshes links. Repeating queries or restarting pages does not reindex.

Binding discovery can include imports, reexports, aliases, external variables and registries. It can stop at ambiguity or unresolved modules. Complete delivery covers only discovered context. Keep repo/publication boundaries and conflicting source/index evidence separate.

- `truncated` shortens metadata only.
- `context omitted … reasons unavailable` means needed source could not be verified or read. Content paging cannot recover it.
- `response-too-large` means incomplete delivery. Split the batch or narrow the selection and report remaining gaps.
