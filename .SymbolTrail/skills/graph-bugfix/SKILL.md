---
name: graph-bugfix
description: >-
  Diagnose faulty code behavior and implement requested fixes.
  Use local SymbolTrail MCP first for unknown paths or links with a real selector, even offline.
  Skip routine text, styles, docs, diff review and standalone tests.
---

# Diagnose and fix a bug

Respect explicit tool and scope limits. Edit only on request. **Local SymbolTrail over stdio with a local index works offline** for name, position, prefix and context queries.

## Choose the next step

- For known local work, literal text, styles, docs, config or test commands without dependency questions, skip MCP and cards. Read only missing lines.
- For unknown implementations, links or impact with a real selector, **use MCP before listing, searching or reading source**. Treat reproducer inputs as data unless identified as project source. Don't guess symbols from symptoms or technology names.
- If an import or prior result uniquely identifies the defining file and declaration, don't use `find` to locate it again. Read missing lines there or use `context` directly for missing links. Names, filenames, barrel imports, unresolved aliases and ambiguous reexports alone are insufficient.

## Before calling SymbolTrail

**Read each method's card once per task before its first call, even if you know the syntax.** Read all currently needed, unread cards in one operation. If another method is needed later (including via `open`), read only its card if still unread. Never reread a card for retries, continuations or a change of skill. Skip unused methods and their cards.

- [find](../graph-orchestrator/references/cards/find.md) for an exact name (including commands, fields and parameters), position, issue or commit.
- [map](../graph-orchestrator/references/cards/map.md) for an area by snapshot-relative file or folder prefix other than `.`.
- [context](../graph-orchestrator/references/cards/context.md) for file declarations. On a declaration, use `incoming` for callers and their arguments or state, `outgoing` to resolve calls from its body, `both` only when both matter.
- [review](../graph-orchestrator/references/cards/review.md) for diff impact, [cycles](../graph-orchestrator/references/cards/cycles.md) for import cycles, [dead](../graph-orchestrator/references/cards/dead.md) for unused candidates.

Discover deferred methods like `mcp__SymbolTrail__find` via `ALL_TOOLS` or `tool_search`. Batch 1–8 independent selections of one method in `{ queries: [{ ... }] }`. Resolve relative paths from the snapshot root. Omit unknown `repo`. Reserve semantic `q` for permitted searches with known vectors and no better selector.

## When direct access helps

Without a usable selector, try scoped `rg -l -F` for the most distinctive supplied literal, then a narrow filename glob if needed. Avoid broad generic searches after a miss. Use MCP at the new address only for unresolved implementations or links. If MCP is unavailable or lacks coverage, use local evidence and report limits.

## Establish evidence

Identify the missing fact. Reuse `[SOURCE]` and shell reads, skip established links and read only missing lines for local conditions, assignments, imports or types. Follow dispatch keys, aliases, reexports or shared handlers toward the relevant implementation. If no useful link remains, focus on a distinctive symptom or error literal.

Separate current source, indexed links and executed tests. Imports, bindings, candidates and `likely` links alone cannot prove runtime behavior. Stop once the requested fact is established, even on a partial page. Follow supplied continuations unchanged only for missing evidence or required completeness. For absence or exhaustive claims, finish relevant selections and required text, state the scope and report unresolved targets or stale links.

The [output reference](../graph-orchestrator/references/cards/common.md) is optional. Consult it only for details on metrics, coverage, continuations or errors.

## Decide and verify

Reproduce when needed and allowed. Stop tracing once the faulty operation and branches to preserve are clear. Check producers, exports, registrations and consumers before shared contract changes.

When permitted, verify through the affected entry point with a regression distinguishing old and corrected behavior. Run required checks. If verification depends on changed links, repeat the query after index refresh. Report gaps.
