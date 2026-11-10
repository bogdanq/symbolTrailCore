# Callees card

`callees({ queries: [{ file: "a.js", symbol: "foo" }] })`

`symbol` accepts a declaration name or its exact indexed symbol, including same-named declarations on one line.

The first logical overview contains at most 100 calls. A manual `more` callee label (for example `foo`, `obj.foo` or `new C`, without arguments) selects that exact outgoing label; `all` and manual subsets bypass the overview cap. The shared delivery budget can split any logical page into content fragments before exposing its next address page.

Read [basics](common.md) for unfamiliar notation/shared budgets. Signature, optional return type and caller metrics precede outgoing calls. Binding pointers supplement definitions with original variables/parameters when their addresses are not already shown.

`candidates` supplements one call without increasing `calls`; follow its supplied `open` commands to inspect alternatives.

Example logical response excerpt (complete selection; only the selected body's source is shown):

```text
foo  a.js:1:10-5  function foo(a)
callers 4 · testCall 0
calls 3
selection · total 3 · start 0 · shown 3 · remaining 0 · complete
definitions 2 · new 2 · prior 0 (page targets)
  a.js
    bar
      2:3
      4:3 (a)
    3:3 call baz
definitions
  bar function a.js:10-110
    via bar a.js:2, bar a.js:4
  baz function a.js:120-220
    via baz a.js:3
source a.js:1-5
1  function foo(a) {
2    bar();
3    baz();
4    bar(a);
5  }
```

Repeated callees share one name heading; locations beneath it are separate calls. `(a)` records arguments. Here call snippets are suppressed because the selected function's body follows. Definitions retain full ranges; their verified bodies can follow through content tails regardless of size. A single callee retains role/name on its row. Several called names on one line can share a row: `2:1 call bar baz  bar(baz())`.

When snippets are absent, equal repeated-name leaves can share a coordinate list; different recorded arguments remain separate. A standalone call row retains `call name`. Within one selection page, separate call groups can share identical inline code at the same repo/file/line. This text reuse can cross parent/callee headings; each call address stays in its original group. Outgoing call rows alone do not expose every branch or computation.

`definitions N · new M · prior K (page targets)` counts resolved targets on this logical address page, splitting targets first reached here from those already reached by the delivered prefix; each repository's `definitions` lists their name/kind, range and `via` calls. Cross-repository `via` adds the caller's `repo NAME`. Exact indexed symbols resolve aliases and deduplicate repeated targets within the displayed selection; missing targets are not guessed by name. Verified bodies can follow as `source`. `via` retains indexed `likely`; a definition does not strengthen that evidence. A parameter is a callback binding, not a runtime implementation, and has no body.

Address continuations introduce definition context only for targets first reached on that page; all newly reached definition bodies are considered. The selected body is supplied only on the first address page, with content continuations preserving it in full. Later address pages use recorded arguments rather than repeating the selected body's inline source.
