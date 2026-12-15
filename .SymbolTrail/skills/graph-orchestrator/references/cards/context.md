# Context card

Use `context({ queries: [{ file: "src/jobs/run.js", symbol: "run", direction: "incoming" }] })` for consumers of a known declaration. Skip this call when existing evidence covers the requested links. Use `outgoing` for calls made by the selected body, and `both` only when the task needs both directions. The default is `both`. Use `repo` to disambiguate paths, `line` to disambiguate positions and the exact indexed `symbol` when necessary.

`no-symbol` means the file was resolved but the requested symbol was absent. A valid declaration with zero links still has its indexed address. If the selector remains unclear, check the file inventory. For unavailable source follow the [direct access rules](../../SKILL.md#when-direct-access-helps).

## File inventory

Omit `symbol` and `direction` to list declarations in a known file. The result gives addresses and signatures. `open context` selects a declaration with indexed consumers. Follow a transition only when those relationships are needed. Continue the inventory with its supplied page command when you need declarations beyond the delivered text.

## Incoming

Incoming uses follow indexed target identity. For a call or reference, `line` selects the occurrence before resolving its stored target. The card retains that occurrence as `selected`. Disambiguate same-name occurrences with different targets. An explicit binding declaration selects that binding.

`incoming N files=M` counts production and test sites across roles. Files are distinct repo/path pairs. The header's `fanIn` and `testCall` count calls as described in [basics](common.md#call-metrics). A project declaration with `fanIn=0` can still have same-file calls, reads, type uses and imports. For project declarations, a file filter narrows the rows while the header still describes the full incoming set. For library targets, the counts follow the selected consumer scope. Treat `possible incoming` separately from confirmed sites. A zero `testCall` does not exclude tests through a public entry point.

```text
incoming 4 files=1
 b.js
  bar:4:10-18
   5:3 6:3 8:3 call foo
   7:10 call foo · args a
```

The example shows four calls under one parent. Count calls separately from reads, imports, type uses and tests. `test N call` counts call sites shown in the test group. When `categories covered` is present, use it for the accumulated coverage of each role and test category on partial address pages. `likely imported` qualifies an indexed relation that still requires source evidence for runtime behavior.

Reexports are indexed file edges with saved export positions. Export transitions can reach read, type and import consumers. Resolved aliases keep the original declaration's identity across same-line declarations and rename chains. `reexports unresolved` calls for reindexing when the missing edges matter. In that case completeness covers resolved places only.

Incoming cards can show current enclosing bodies and used bindings. Within each repository, source files with confirmed production calls come first, followed by other production uses and test files. Top-level sites can appear without a callable parent. A supplied body replaces its inline snippet. Rendered source is current where verified and relationships come from the index. `similar` entries are bounded hints with no continuation and are separate from consumer counts.

Pass a consumer file in `more` with `direction: "incoming"` to restrict the rows to that file. For a library target, this direction starts with the selected file. Follow its `open context` command to expand the selection across the selected repo. Library cards give package, name and signature. Counts include the selecting use if it is in scope.

## Outgoing

`direction: "outgoing"` follows calls from the selected declaration. The first address page shows up to 100 calls by default. Use `more: "all"` for the whole call selection or the exact printed callee label without arguments, e.g. `foo`, `obj.foo` or `new C`. The filter narrows calls. The response can still include the full caller body, even if shell already showed it.

`outgoing N` counts calls in the selected scope. The header gives the declaration and its call metrics. Each call includes its location, form and recorded identifier arguments. An arrow gives the indexed target. `binding` identifies a variable or parameter, and `candidates` gives possible targets for one call. Cross-repository addresses name the destination repository alongside the target or binding.

## Both directions

Both sections use the same grouping. A repository heading scopes the files, enclosing declarations group repeated places, and a single place can fit on one line. Packed coordinates remain distinct occurrences. `line@offset` gives the line and UTF-16 offset when a column is unavailable.

```text
incoming 2 files=1
 repo app
  src/http.js
   handle:3:10-7
    4:3 5:3 call run · args body

outgoing 1
 repo jobs
  src/jobs/run.js:5:10 call save · args body · → save src/store.js:3 repo storage
```

A call shared by both directions appears once with `also outgoing`. `[SOURCE]` follows the relationships. It can include the verified selected declaration and source for incoming places. Outgoing targets are represented by addresses. [Choose the next step](../../SKILL.md#choose-the-next-step) according to whether you need local code or further relationships. Within each repository the selected production body precedes consumer files. Production calls come before other production uses and test files. Lines within each source file stay in source order.

Both directions share one address page of up to 24 sites by default and one cursor. `selection 0+2/4 partial` means the page selected two of four sites before grouping. Test rows can appear on later pages. Use a single direction for a manual file or callee filter.

## Continue only for needed evidence

Open a continuation when it can supply a specific missing fact. Copy the full `page context(...)` or `open context(...)` command, including `direction` and opaque `more`. When the required text is on a `delivery` continuation, finish that text before advancing the address selection. A literal `more: "all"` starts over and clears any candidate selection. Follow the candidate card's own `open context` command to expand its scope. For complete results or absence claims, finish the relevant scopes using [basics](common.md#complete-the-required-result).
