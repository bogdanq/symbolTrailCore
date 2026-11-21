# Callees card

Outgoing calls follow the selected declaration. The first overview has at most 100 calls; manual `more: "all"` or exact callee labels (`foo`, `obj.foo`, `new C`, without arguments) bypass that cap.

The header gives signature, optional return type and `calls=N`, the selected body's outgoing call-site count. Its incoming `callers=N` is the shared `fanIn` metric; `testCall` follows [basics](common.md#call-metrics).

`candidates` belongs to one outgoing call and adds no calls. Repeated names share a heading; coordinates beneath are distinct calls. `(a)` records arguments; different arguments remain separate even when coordinates can be packed.

```text
calls=3
definitions=2 new=2 prior=0 (page targets)
 a.js
  bar
   2:3
   4:3 (a)

  3:3 call baz
```

`definitions=N new=M prior=K` counts resolved targets on this logical address page: first reached here versus earlier in the delivered prefix. Definition groups retain name/kind, ranges and `via` call sites; cross-repo `via` adds the caller's repo. Exact indexed symbols resolve aliases/deduplicate targets; missing targets are not guessed by name.

`via likely` stays uncertain even if a definition is supplied. Parameter/callback bindings are not runtime implementations and have no body.

The selected body's current source appears on the first address page and suppresses its call snippets; later pages use recorded arguments. Definitions can supply verified target bodies. Address pages add definition context only for targets first reached there; earlier targets are not redelivered. Binding pointers identify original variables/parameters not already represented. Outgoing rows alone do not expose every branch or computation.
