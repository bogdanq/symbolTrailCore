# Context card

Use `context({ queries: [{ file, symbol, direction: "incoming" }] })` for consumers. For calls from a body, select the enclosing declaration with `direction: "outgoing"`. The default `both` shares a page across directions.

## Select the target

- For a file inventory, omit `symbol` and `direction`. The result lists addresses and signatures. An `open context` command can select a declaration with indexed consumers.
- For links, pass a declaration name or exact indexed `symbol`. Disambiguate paths with `repo`, repeated names with declaration `line` and same-line declarations with the exact indexed symbol.
- For incoming links at a call or reference, `line` selects the occurrence before resolving its stored target. The card retains that occurrence as `selected`. Distinguish same-name occurrences with different targets. An explicit binding declaration selects the binding.
- `no-symbol` means the file resolved but the symbol was absent. A valid declaration with zero links still has an indexed address. Check the inventory if the selector remains unclear.

## Incoming

`incoming N files=M` counts production and test sites across roles and distinct repo/path pairs. Separate calls from reads, imports and type uses. Keep `possible incoming` separate from confirmed sites. Verify `likely imported` in source. A project declaration with `fanIn=0` can still have same-file calls and non-call uses. See [call metrics](common.md#call-metrics) for counter definitions.

```text
incoming 4 files=1
 b.js
  bar:4:10-18
   5:3 6:3 8:3 call foo
   7:10 call foo · args a
```

These are four calls under one parent. Top-level sites can lack a parent. `test N call` counts calls to the selected target in the test group. `categories covered` tracks accumulated role and test coverage on partial pages. Tests may appear on later pages. Zero `testCall` leaves indirect tests open. `similar` hints have no continuation and add no consumers.

Uses of a function’s result count toward `incoming` without increasing its `fanIn` or `testCall`. On these rows, `via` identifies a confirmed function or method with a different name. `possible targets N` counts candidates for one site.

Reexports use indexed file edges with export positions. Export transitions can reach read, type and import consumers. Resolved aliases retain declaration identity across same-line declarations and rename chains. With `reexports unresolved`, coverage includes resolved places only. Reindex if missing edges matter.

To restrict rows to one consumer file, pass it in `more` with `incoming`. Project headers still count the full incoming set. Library cards show package, name and signature. Their scope starts with the selected file and counts the selecting use if in scope. Use the supplied `open context` to expand to the selected repo.

## Outgoing

`outgoing N` counts calls in scope. Each row gives location, form and recorded identifier arguments. Arrows point to indexed targets. `binding` identifies a variable or parameter and `candidates` lists possible targets. Cross-repository targets and bindings name the destination repo.

The first page selects up to 100 calls by default. To filter calls, pass the exact printed callee label without arguments in `more`, e.g. `foo`, `obj.foo` or `new C`. The full caller body can still appear.

## Both directions

Both directions share one cursor and a default first page of up to 24 sites before grouping. A shared call appears once with `also outgoing`. Use a single direction for file or callee filters. `line@offset` gives the line and UTF-16 offset when the column is missing.

## Source and continuations

`[SOURCE]` can show the selected declaration, incoming parents and used bindings. A supplied body replaces its inline snippet. Outgoing targets have addresses. Within each repo, the selected production body precedes production callers, other production uses and tests. Files retain source order.

Finish required `delivery` text before advancing addresses. Preserve `direction` and opaque `more` in supplied commands. Manual `more: "all"` restarts selection and clears any candidate selection. To expand a candidate's scope, use its own `open context` command. See [coverage details](common.md#complete-the-required-result) for overlapping scopes or interrupted pages.
