# Source delivery

Read for unfamiliar source/omission details. Shared delivery budgets are in [basics](common.md); continuations are in [pages](pages.md). Tool-specific body selection stays in each card.

`source b.js:4-7` introduces numbered current lines, optionally with `repo NAME`. Callers/callees/review can supply complete function/method/class bodies without a per-body line/character cap. Blocks require matching current declaration identity/spans. Address ranges can still be indexed when current source cannot be verified.

Source lines are emitted once per logical query by repo/file/line; overlapping later blocks contain only missing portions. Snippets covered by source blocks are suppressed. Batch elements each retain their own complete source context, including duplicate queries, so each can be replayed independently.

Large bodies, binding statements and snippets continue through the supplied content tail instead of being omitted for budget or size. A fragment can continue inside a source block or a long line; its `delivery` summary carries the logical text position and source-block pointer. Follow the tail before reading the same ranges from disk. Review can still report `context omitted ... reasons unavailable` for current source that could not be verified/read.

A source header names the complete logical block, not proof that every named line has arrived in the current fragment. Count only delivered numbered lines; a split line is complete after its continuation. `delivery.shown` gives the exact fragment length after the summary, excluding the following continuation call.

Source can include used ES import/reexport statements and external variables, registries or aliases, without a per-statement line/character cap. Discovery still stops after 6 hops / 16 binding selections per body, at ambiguous/namespace bindings or unresolved module paths. Delivery completeness covers selected context, not undiscovered bindings. Supplied statements prove neither runtime dispatch nor complete value flow.
