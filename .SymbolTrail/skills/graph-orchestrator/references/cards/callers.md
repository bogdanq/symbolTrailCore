# Callers card

Consumers/incoming calls follow indexed target identity. Without `symbol`, the result lists file declarations (`selection "declarations"`), not consumers or bodies. Symbol cards accept manual `more` file subsets or `all`; declaration lists accept `all` or a supplied page token.

For a call/reference selection, `line` identifies the occurrence before resolving its stored target. The card opens that target and retains the occurrence as `selected`. Same-name occurrences with different targets require disambiguation; explicit binding declarations stay binding selections.

`callers=N files=M` counts production/test sites of all roles; files are distinct repo+path pairs. Header metrics follow [basics](common.md#call-metrics). A variable selection follows its exact binding, shown in the header. `possible callers` stays separate from confirmed sites/counts.

```text
b.js 4 call
 bar:4:10-180 function bar()
  5:3 6:3 8:3 foo();
  7:10 return foo(a);
```

This is four calls under one parent. `likely imported` can qualify a parent/group/site without proving runtime cause. Inherited roles can be read/import rather than call; count requested direct calls separately from other roles and tests. `test N call` counts shown calls. On partial pages, use cumulative `categories covered`; unseen tests may remain.

Reexports are indexed file edges with saved export positions, not runtime calls. Export transitions open consumers for read/type/import uses too. Aliases open their original declaration; same-line declarations and renamed chains retain identity. `reexports unresolved` requires reindexing; complete then covers resolved places only.

Symbol cards can supply current enclosing bodies and used bindings; top-level sites may have no callable parent. A supplied body suppresses its inline snippet. Symbol-site snippets are reread when rendered; relationships stay indexed.

Similar gives at most six hints without continuation, not complete consumers.

Library cards show package/name/signature, not library implementation. Consumer scope defaults to the selected file. Ordinary library `more: "all"` selects consumers across the selected repo; a manual file selects that file. Counts include the selecting use if in scope. Supplied transitions preserve candidate selections/scope.
