---
name: graph-orchestrator
description: >-
  Investigate code behavior and dependencies with SymbolTrail MCP as the primary
  source of indexed declarations and relationships. Use for code navigation and
  investigation across declarations.
---

# Investigate code

Analysis is read-only; implement changes only when requested.

## Choose the next step

- Before each query, identify the fact you still need to answer a specific part of the task. Stop investigating that part once the evidence you have supports the answer.
- Choose the narrowest query that can establish the missing fact. Batch independent known targets and resolve dependent targets in order.
- Use SymbolTrail first for missing indexed declarations, targets, consumers and structural facts at each unresolved step. Honor explicit MCP requests for supported operations.
- If an address is known and only source is missing, read that source directly; do not query `find`, `callers` or `callees` just to obtain its body.
- Use text search for configuration, string registrations, code outside the index, or a specific link an appropriate MCP query left unresolved. If MCP is unavailable or lacks a capability, report the limitation and use permitted fallbacks for that missing evidence. Do not replace indexed navigation with a custom repository scanner.
- Resolve material gaps or exclude them by evidence. Report remaining gaps when evidence is unavailable, task constraints prevent investigation, or code cannot determine the answer.

## Read source

Before reading, subtract text already delivered by MCP, the user or filesystem tools. Read only missing necessary ranges, bounded and numbered on the first read. Do not reread covered text for confirmation, citations, line numbers or presentation. Coverage expires only after relevant source changes or loss of needed text from context.

Follow a supplied continuation containing needed source or commands before fetching that content elsewhere. [Basics](references/cards/common.md) defines delivered coverage and completion.

## Select a tool

- `find`: locate an unknown target. `map`: inspect an area.
- `callers`: consumers and incoming calls by indexed target identity, with enclosing source when available. Select a known declaration or call/reference occurrence directly; otherwise locate it first.
- `callees`: outgoing calls and indexed targets of a selected body.
- `dead`: dead-code candidates; `cycles`: import cycles.
- `review`: raw diff and external consumers of changed declarations. Reuse supplied diff and relationships; request only missing evidence.

Before the first request, load [basics](references/cards/common.md) and the chosen `references/cards/<tool>.md`. Load another card only for the next operation or an actual returned format; `find` can return callers. Reuse loaded references unless changed or unavailable. Follow the live client schema; do not invent arguments or repeat an invalid request unchanged. A local CLI does not establish an active MCP connection.

## Establish evidence

- Separate indexed links, source-confirmed behavior and hypotheses. Parameters/types, bindings, candidates and `likely` do not prove runtime implementations.
- Trace relevant calls, arguments, returns and indirect implementations through their producers, consumers and conditions. A binding or forwarding step alone does not establish the result.
- Verify every transition of a reported execution path and their compatibility under the same inputs, branches, order and state changes. Preserve necessary intermediate steps in explanations, diagrams and scenarios. Resolve contradictions with source or targeted execution; label unresolved paths uncertain.
- In impact analysis, close a branch only when source excludes the affected case or proves unchanged behavior. For public contract changes, inspect relevant forwarding, exports, registrations and consumers beyond edited files, including deleted/renamed declarations. Missing pointers do not prove safety.

Run required checks within user limits; additional checks must resolve material uncertainty. Reuse results until relevant code, configuration or environment changes. Distinguish source reasoning, tests read and tests executed. Use [graph-bugfix](../graph-bugfix/SKILL.md) for diagnosis and requested repairs.
