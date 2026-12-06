---
name: graph-orchestrator
description: >-
  Investigates code behavior and dependencies in repositories indexed by SymbolTrail.
  Use for code navigation, including locating a single named symbol or finding one
  consumer. Query SymbolTrail MCP first for missing indexed facts.
---

# Investigate code

Analysis is read-only; implement changes only when requested.

## Choose the next step

Identify the missing fact and choose the narrowest operation that can establish it. Batch independent selections of the same method and resolve dependent selections in order. Honor explicit MCP requests for supported operations.

- **Missing symbol location.** Use `find` for indexed declarations, calls, value references and import bindings, including a lookup for one named symbol. When you only need locations, use `raw: true` to keep the result in points format and narrow by file or repo when known.
- **Source at a known address.** Read the missing lines directly under the source rules below.
- **Missing relationships.** Use `callers` for consumers of a known declaration or selected occurrence, and `callees` for outgoing calls from a known declaration. Use `find` first when you need to locate the target.
- **Text or files outside the index.** Use the client's text search for literals, configuration, markup, styles, prose and files outside the index. Use a scoped fallback for evidence an appropriate MCP query leaves unresolved. If MCP is unavailable or lacks the required capability, report the limitation and use a permitted fallback for that evidence.

For a mixed request about `failData` and the message `"нет данных"`, use `find` for the symbol and text search for the message.

Use `map` for an area overview, `dead` for dead-code candidates, `cycles` for import cycles, and `review` for raw diff and external consumers of changed declarations. Reuse any supplied diff and relationships.

Before the first MCP request, load [basics](references/cards/common.md) and the chosen `references/cards/<tool>.md`. Load another card only for the next operation or an actual returned format. Reuse loaded references unless changed or unavailable. Follow the live client schema and adjust invalid requests to match it. A local CLI does not establish an active MCP connection.

Stop investigating each part once the evidence supports the answer. Report material gaps that remain after available checks or where task constraints prevent investigation.

## Read source

Before reading, subtract text already delivered by MCP, the user or filesystem tools. Read only missing necessary ranges, bounded and numbered on the first read. Do not reread covered text for confirmation, citations, line numbers or presentation. Coverage expires only after relevant source changes or loss of needed text from context.

Follow a supplied continuation containing needed source or commands before fetching that content elsewhere. [Basics](references/cards/common.md) defines delivered coverage and completion.

## Establish evidence

- Separate indexed links, source-confirmed behavior and hypotheses. Parameters/types, bindings, candidates and `likely` do not prove runtime implementations.
- Trace relevant calls, arguments, returns and indirect implementations through their producers, consumers and conditions. A binding or forwarding step alone does not establish the result.
- Verify every transition of a reported execution path and their compatibility under the same inputs, branches, order and state changes. Preserve necessary intermediate steps in explanations, diagrams and scenarios. Resolve contradictions with source or targeted execution; label unresolved paths uncertain.
- In impact analysis, close a branch only when source excludes the affected case or proves unchanged behavior. For public contract changes, inspect relevant forwarding, exports, registrations and consumers beyond edited files, including deleted/renamed declarations. Missing pointers do not prove safety.

Run required checks within user limits; additional checks must resolve material uncertainty. Reuse results until relevant code, configuration or environment changes. Distinguish source reasoning, tests read and tests executed. Use [graph-bugfix](../graph-bugfix/SKILL.md) for diagnosis and requested repairs.
