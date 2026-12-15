---
name: graph-bugfix
description: >-
  Diagnose faulty code behavior and implement requested fixes.
  Use local SymbolTrail MCP first for unknown paths or links with a real selector, even offline.
  Skip routine text, styles, docs, diff review and standalone tests.
---

# Diagnose and fix a bug

Respect explicit tool and scope limits. **Local SymbolTrail over stdio can query a local index under a network ban.** Name, position, prefix and context queries work offline.

## Locate the cause

For known local operations, literal text, styles or docs without dependency questions, skip MCP and read only missing lines. For an unknown implementation or link, **call MCP before listing, searching or reading source when a real selector exists**. Treat paths and names in reproducer inputs as data unless identified as project source. Avoid guessing symbols from symptoms or technology names.

Discover deferred methods like `mcp__SymbolTrail__find` via `ALL_TOOLS` or `tool_search`. Batch independent selections in `queries`.

If an import or prior result uniquely identifies the defining file and declaration, don’t call `find` just to locate it again. Read missing lines there or use `context` directly for missing links. A name, filename, barrel import, unresolved alias or ambiguous reexport alone is insufficient.

- `find` by exact `name` (including a command, field or parameter) or `{ file, line }`.
- `map` by known snapshot-relative file or folder `prefix` other than `.`. Reserve semantic `q` for permitted searches with known vectors and no better selector.
- `context` with `{ file }` lists declarations. For links, query a known declaration directly.

## After find or another lookup

Before another read, identify the missing fact and exclude ranges already shown by `[SOURCE]` or shell. Skip queries for established links.

- Identify callers or compare their arguments and state → `context({ queries: [{ file, symbol, direction: "incoming" }] })` on the declaration.
- Resolve a call target → `context` with `direction: "outgoing"` on the enclosing function.
- Check a local condition, assignment, import or type → read just the missing lines.

Follow a dispatch key, alias, reexport or shared handler only toward the relevant implementation. If no useful link remains, focus on a distinctive symptom or error literal. Skip unrelated layers and repeated misses.

With no usable implementation selector, try scoped `rg -l -F` for the most distinctive supplied literal first. Use a narrow filename glob if needed. After a miss, avoid broad searches for generic names. Query MCP at the new address only for unresolved implementations or links. If MCP is unavailable or lacks coverage, use local evidence and report limits.

## Decide and verify

Reproduce when needed and allowed. Stop tracing once the faulty operation and branches to preserve are clear. Edit only on request. Check producers, exports, registrations and consumers before shared contract changes.

When permitted, verify through the affected entry point with a regression distinguishing old and corrected behavior. Run required checks. If verification depends on changed links, repeat the query after index refresh. Report gaps.

Follow continuations only for missing evidence. For details see [coverage and freshness](../graph-orchestrator/references/cards/common.md#complete-the-required-result).
