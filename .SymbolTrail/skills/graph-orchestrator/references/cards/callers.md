# Callers card

Follow indexed target identity for a declaration's consumers/incoming calls and their enclosing source. `shape` selects recorded names/forms. Count only call-role sites for direct-call totals in the requested scope; keep other roles and tests separate.

Without `symbol`, lists file declarations (`selection "declarations"`), not complete consumers; with it, lists consumers. Symbol cards accept manual `more` file subsets or `all`; declaration lists accept only `all` or a supplied page token. No fixed first-page site cap.

For call/reference selections, `line` selects the occurrence before resolving its stored target. An indexed target opens its declaration, retaining the occurrence as `selected`. Same-name occurrences sharing a target can resolve together; different targets require a choice. Explicit binding declarations remain binding selections.

Library cards show `source package · name · signature` metadata, no library implementation body. Consumer scope defaults to the selected file. For ordinary library selections, manual `more: "all"` selects the target's consumers across the selected repo; a manual file selects that file. Counts and incoming metrics cover confirmed uses in scope, including the selecting use when in scope. Supplied `open`/`page` calls preserve candidate selections and scope.

`possible callers` lists possible usages separately from confirmed sites and metrics.

`callers N` includes production and test sites of all roles; files count by repo+path; `fanIn` and `testCall` count calls only. Querying a variable finds calls through its exact binding; its header supplies that address.

Example logical response excerpt (complete selection; only Baz's source block is shown):

```text
foo  a.js:10:10-12  function foo()
fanIn 5 · fanOut 1 · testCall 0 · fragilityCallers 2
callers 5 · 2 files
selection · total 5 · start 0 · shown 5 · remaining 0 · complete
b.js  4 call
  bar:4:10-180 function bar()
    5:3 6:3 8:3  foo();
    7:10  return foo(a);
c.js:3:10 call foo baz:1:17-5
source c.js:1-5
1  export function baz(a, b) {
2  
3    return foo(a, b);
4  
5  }
```

`b.js 4 call` counts four calls; three share a snippet row under bar. Baz's source suppresses its inline snippet.

`likely imported` can qualify a parent heading, group or single site; it does not establish runtime cause. Mixed-role file-groups retain read/import leaf roles even within a single-role parent; single-role file-groups can omit leaf roles. Leaf names appear only when different from the card symbol. `12:3 18:7 read value` contains two reads; production/test sections retain their boundaries. Bare locations under `read` are reads, not calls.

`test N call` counts shown calls. Missing tests on a partial page do not mean none exist: `categories covered` reports cumulative production/test-role coverage, including categories not yet displayed. `reexport` comes from indexed file edges and exact saved export positions; it is not a runtime call. Same-line declarations, renamed chains and exported arrows remain distinct. A recorded alias opens its original declaration. Legacy/unresolved export positions produce `reexports unresolved`; reindex and treat complete as covering resolved places only until then.

Export transitions open consumers even for read/type/import-only uses. Site order is fixed before rendering, without prioritizing calls over other roles or tests; presentation can still group these categories.

Symbol cards can append source for all selected consumers' parent declarations and discovered used bindings. Top-level sites can have no callable parent. Similar returns up to six hints without continuation, suppressing known declaration addresses. File declaration lists add ranges without bodies.

Symbol-site page snippets are reread from disk when rendered. Matching current declarations can supply ranges/signatures, including defaults. Other tools' snippet freshness can differ.
