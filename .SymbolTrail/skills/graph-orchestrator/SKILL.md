---
name: graph-orchestrator
description: >-
  Locate code, trace behavior, callers, tests and change impact in SymbolTrail projects.
  Use local SymbolTrail MCP first for unknown paths or links with a real selector, even offline.
  Skip local edits, literal text, styles and docs without dependency questions.
---

# Investigate code

Respect explicit tool and scope limits. Edit only on request. **Local SymbolTrail over stdio can query a local index under a network ban.** Name, position, prefix and context queries work offline.

## Choose the next step

For known local edits, literal text, styles, docs, config or test commands without dependency questions, skip MCP and cards. Read only missing lines.

For unknown implementations, callers, call chains or impact, **call MCP before listing, searching or reading source when a real selector exists**. Treat paths and names in reproducer inputs as data unless identified as project source. Avoid guessing symbols from symptoms or technology names.

Discover deferred methods like `mcp__SymbolTrail__find` via `ALL_TOOLS` or `tool_search`. Batch 1–8 independent selections per method in `queries`. Omit unknown `repo`.

If an import or prior result uniquely identifies the defining file and declaration, don’t call `find` just to locate it again. Read missing lines there or use `context` directly for missing links. A name, filename, barrel import, unresolved alias or ambiguous reexport alone is insufficient.

- `find` by exact `name` (including a command, field or parameter) or `{ file, line }` with optional `column`.
- `map` by known snapshot-relative file or folder `prefix` other than `.`. Reserve semantic `q` for permitted searches with known vectors and no better selector.
- `context` with `{ file }` lists declarations. For links, query a known declaration directly.
- Use `review` for diff impact, `cycles` for import cycles and `dead` for unused candidates.

## After find or another lookup

Stop at the address for location questions. Before another read, identify the missing fact and exclude ranges already shown by `[SOURCE]` or shell. Skip queries for established links.

- Identify callers or compare their arguments and state → `context({ queries: [{ file, symbol, direction: "incoming" }] })` on the declaration.
- Resolve a call target → `context` with `direction: "outgoing"` on the enclosing function. Use `both` only when both directions matter.
- Check a local condition, assignment, import or type → read just the missing lines.

Follow a dispatch key, alias, reexport or shared handler only toward the relevant implementation. If no useful link remains, focus on a distinctive symptom or error literal. Skip unrelated layers and repeated misses.

## When direct access helps

With no usable implementation selector, try scoped `rg -l -F` for the most distinctive supplied literal first. Use a narrow filename glob if needed. After a miss, avoid broad searches for generic names. Query MCP at the new address only for unresolved implementations or links. If MCP is unavailable or lacks coverage, use local evidence and report limits.

## Establish evidence

- Trace arguments, returns and state. Imports, bindings, candidates and `likely` links alone cannot prove runtime behavior. For test coverage, check incoming calls and assertions through the relevant entry point. Zero `testCall` leaves indirect tests open.
- Before a shared contract change or rename, check affected producers, exports, registrations, forwarding and consumers, including removed names. Run required checks within scope. Distinguish current source, indexed links and executed tests.
- Stop once the requested fact is established, even on a partial page. For bugs, stop tracing once the faulty operation and branches to preserve are clear. Follow supplied continuations unchanged only for missing evidence or required completeness. For absence or exhaustive claims finish relevant selections and required text, scope the claim and report unresolved targets or stale links.

Optional references for unfamiliar output, errors or coverage include [common](references/cards/common.md), [find](references/cards/find.md), [map](references/cards/map.md), [context](references/cards/context.md), [review](references/cards/review.md), [cycles](references/cards/cycles.md), [dead](references/cards/dead.md).
