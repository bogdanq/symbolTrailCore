# Callers card

`callers({ queries: [{ file: "a.js", symbol: "foo" }] })`

Without `symbol`, lists file declarations; with it, lists that declaration's consumers. A symbol card accepts a manual `more` file subset or `all`; a declaration list accepts only `all` or its supplied page token. There is no fixed first-page site cap; the shared delivery budget splits long logical cards into content pages.

`symbol` accepts a declaration name or its exact indexed symbol. A declaration line distinguishes repeated names on different lines; the exact indexed symbol also distinguishes declarations sharing a name and line. Preserve supplied selectors in transitions.

For a call/reference selection, `line` selects that occurrence before resolving its saved target. Repeated occurrences of one target can share a name selection; different targets require a choice. An indexed target opens its declaration and retains the original occurrence as `selected`. Explicit binding declarations remain binding selections. A library target adds `source package · name · signature` and defaults to consumers in the selected file. `more: "all"` opens all consumers of that stored library card within the selected repository; a manual file selects that file. The card supplies an `open` command when other files have consumers. Library header counts and incoming metrics describe that selected file/all scope, including calls from the file used to select the symbol. Address and content continuations retain the scope. It has no indexed implementation body. Stored library identity includes package/name/signature and available version/owner metadata; it does not prove a runtime implementation.

`possible callers` lists candidate usages separately from confirmed sites and metrics. Opening a candidate preserves its possible status.

Read [basics](common.md) for unfamiliar notation/shared budgets. `callers N` includes production and test sites of all roles; files are counted by repo+path; `fanIn` and `testCall` count calls only. Querying a variable finds calls through its exact binding; its header already supplies that address.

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

`b.js 4 call` counts four calls; three share a snippet row under bar. Baz is supplied as source, so its inline snippet is suppressed. Long verified parent bodies are delivered through content tails as needed.

`likely imported` qualifies a parent heading, its own group or a single site. It does not establish the runtime cause. If a file-group mixes roles, its read/import leaves retain their role even within a single-role parent. A single-role file-group can omit the role on its leaves. A leaf name is retained only when it differs from the card symbol. A coordinate list such as `12:3 18:7 read value` contains two reads of value; production/test sections retain their boundaries. Bare locations under `read` are reads, not calls.

`test N call` counts shown calls. No test section on a partial page does not mean no tests: `categories covered` reports cumulative coverage for production/test roles through that page, including categories not displayed yet. `reexport` is projected from indexed file edges and exact saved export positions; it is not a runtime call. Declarations sharing a line, renamed chains and exported arrow functions remain distinct. Querying a recorded alias opens its original declaration. Legacy or unresolved export positions produce `reexports unresolved`; reindex sources, and treat complete as covering resolved places only until then.

Without symbol the card lists declarations, not their complete consumers; export transitions open consumers even when uses are only reads, types or imports. `selection "declarations"` describes declarations only. Site order is fixed before rendering without prioritizing calls over other roles or tests; presentation can still group these categories.

Symbol cards can append source for all parent declarations of selected consumers, plus discovered used bindings. Top-level sites can have no callable parent. Bodies and full inline snippets use the shared content-delivery protocol without per-card code caps. Similar still returns up to six hints without continuation; known declaration addresses are suppressed. File declaration lists add ranges without bodies.

Symbol-site page snippets are reread from disk when rendered. A matching current declaration can supply its range/signature, including defaults. This does not establish other tools' snippet freshness.
