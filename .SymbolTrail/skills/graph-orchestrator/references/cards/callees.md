# Callees card

The first logical overview contains at most 100 calls. Manual `more` callee labels (`foo`, `obj.foo` or `new C`, without arguments) select exact outgoing labels; `all` and manual subsets bypass the overview cap.

Signature, optional return type and caller metrics precede outgoing calls. Binding pointers supplement definitions with original variables/parameters whose addresses are not already shown.

`candidates` belongs to one outgoing call and does not increase `calls`.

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
  a.js
    10-110 function bar
      via bar a.js:2, bar a.js:4
    120-220 function baz
      via baz a.js:3
source a.js:1-5
1  function foo(a) {
2    bar();
3    baz();
4    bar(a);
5  }
```

Repeated callees share a name heading; locations beneath it are separate calls. `(a)` records arguments. The selected body's source suppresses its call snippets. Definitions retain full ranges and can supply verified bodies. A single callee retains role/name; several called names on one line can share a row: `2:1 call bar baz  bar(baz())`.

Without snippets, equal repeated-name leaves can share coordinates; different recorded arguments stay separate. Standalone rows retain `call name`. Within one selection page, call groups can share identical inline code at the same repo/file/line across parent/callee headings; each address stays in its original group. Outgoing rows do not expose every branch or computation.

`definitions N · new M · prior K (page targets)` counts this logical address page's resolved targets: first reached here versus earlier in the delivered prefix. Each repo's `definitions` groups targets by file, retaining name/kind, range and `via` calls. Cross-repo `via` adds the caller's `repo NAME`. Exact indexed symbols resolve aliases and deduplicate targets within the displayed selection; missing targets are not guessed by name. Verified bodies can follow as `source`. `via` retains indexed `likely`; a definition does not strengthen it. Parameters are callback bindings, not runtime implementations, and have no body.

Address continuations introduce definition context only for targets first reached on that page; all their bodies are considered. The selected body appears only on the first address page. Later address pages use recorded arguments instead of repeating its inline source.
