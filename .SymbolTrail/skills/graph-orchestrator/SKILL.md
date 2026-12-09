---
name: graph-orchestrator
description: >-
  Investigates code behavior and dependencies in repositories indexed by SymbolTrail.
  Use for code navigation, including locating a single named symbol or finding one
  consumer. Query SymbolTrail MCP first for missing indexed facts.
---

# Investigate code

Keep analysis read-only. Implement changes when requested.

## Choose the next step

Choose the next lookup by the fact that could change the answer or edit. Honor the user's tool requirements.

- **Source address found.** When a relevant test import, call site, or lookup points to the implementation, follow that source pointer and read the code needed for the decision. Reuse current `[SOURCE]` lines and source already shown in the task or shell output. The marker `context already delivered` points to earlier source. Read the missing range directly, including the surrounding branch when it matters.
- **Literal or configuration key.** Use `rg -n -F` in the likely implementation paths for a warning, URL key or other exact text. Search unindexed files directly.
- **Indexed name with unknown address.** Use `find` with a concrete declaration or reference name. Narrow by file or repo when known.
- **Area overview.** Use [`map`](references/cards/map.md) when the missing fact is how files or areas are connected. For a local bug, start with a scoped literal search or a known indexed name.
- **Missing indexed relationship.** Use [`context`](references/cards/context.md) with an exact `file` and `symbol`. Each query with `direction: "incoming"` or `direction: "outgoing"` requires `symbol`. Choose `incoming` when the task asks about consumers or a specific consumer fact could change the answer or edit. Choose `outgoing` for calls and their targets, and `both` only when each direction answers a question the task needs. To list a file's declarations, pass `file` and omit `symbol` and `direction`. Batch only independently needed selections. Follow a continuation when it can supply a missing fact or establish requested completeness.

After `no-name`, `no-symbol`, `no-semantic` or an unresolved link, follow the nearest verified source pointer or use scoped text search. Retry an indexed lookup when evidence changes its selector.

## Use the tool schema and card references

Use the live tool schema for ordinary lookups. Open [basics](references/cards/common.md) for coverage, continuation and freshness rules and read the appropriate card reference when its selectors or output need interpretation. Reuse references already loaded. Follow the active MCP schema, correct invalid selectors before retrying and verify availability in the actual MCP client.

- [`find`](references/cards/find.md) returns matching locations. Use `context` when an indexed relationship at the selected location is still needed.
- [`dead`](references/cards/dead.md) lists unused-code candidates. [`cycles`](references/cards/cycles.md) shows import cycles.
- [`review`](references/cards/review.md) supplies raw diff and external consumers for a requested diff investigation or missing external links across changed declarations. Reuse supplied diff and relationships. For a known changed declaration whose consumers matter, start with incoming `context`.

## Establish evidence

- Separate indexed links, source-confirmed behavior and hypotheses. Treat indexed parameters, types, bindings, candidates and `likely` relationships as leads and confirm runtime behavior in current source.
- Trace relevant calls, arguments, returns and indirect implementations through their producers, consumers and conditions. Establish the behavior beyond a binding or forwarding step when it affects the result.
- Verify the transitions of a reported execution path under the same inputs, branches, ordering and state changes. Preserve necessary intermediate steps in explanations, diagrams and scenarios. Resolve contradictions with source or targeted execution and label unresolved paths uncertain.
- In impact analysis, close a branch when source excludes the affected case or proves unchanged behavior. For changes to a public contract, shared signature, field or data shape, inspect the affected producers, forwarding, exports, registrations and consumers beyond the edited files, including deleted or renamed declarations. Read the receiving signature when changing a value's type at a call. Report material gaps in the evidence.

When entry points converge, inspect separate paths where inputs or behavior could change the patch. Run required checks within user limits and distinguish source reasoning from tests executed. Use [graph-bugfix](../graph-bugfix/SKILL.md) for diagnosis and requested repairs.
