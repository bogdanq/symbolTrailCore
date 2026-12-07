---
name: graph-orchestrator
description: >-
  Investigates code behavior and dependencies in repositories indexed by SymbolTrail.
  Use for code navigation, including locating a single named symbol or finding one
  consumer. Query SymbolTrail MCP first for missing indexed facts.
---

# Investigate code

Implement changes when requested.

## Locate the operation

- **Warning, flag, or registered entry point.** Start with `rg -n -F` in the likely implementation paths. For a symbol search in TypeScript, start with `-g '*.ts' -g '!*.test.ts'` and include tests, JSON, or documentation when they answer a specific question. Follow the match or registration to the declaration.
- **Known name with unknown location.** Use `find` with a name observed in the task or source. Narrow by file or repo when available. Use `raw: true` when only locations are needed. After `no-name` or `no-semantic`, follow the nearest source pointer or use a scoped text search. Retry when new evidence changes the selector.

## Get missing links or lines

Identify the missing fact that can change the answer or edit. Use `context` with exact `file` and `symbol` for a known declaration. Start with the short summary and select `direction` when you only need one side. Batch independent selections. Request `detail: "full"` for the direction whose occurrences or source are needed. See [basics](references/cards/common.md) for continuation rules.

On older servers, use `callers` for consumers or `callees` for outgoing calls. File-only `callers` lists declarations in a known file. Use scoped source search for relationships the index cannot supply. Honor explicit MCP requests for supported operations.

After a card, use its `[SOURCE]` lines and `context already delivered` ranges as completed reads. Follow a continuation for a needed relationship or read only a missing range at its known address, for example with `sed -n 'START,ENDp' path`. Read an edited range again when the edit invalidates its evidence. Use [basics](references/cards/common.md) for coverage, continuations and freshness.

Use the live tool schema for ordinary lookups. Open a card under `references/cards/` when its selectors or output need interpretation. Use `map` for area overview, `dead` for unused-code candidates, and `cycles` for import cycles. Use `review` for a requested diff investigation or missing external consumers across changed declarations. For a known changed declaration, start with an incoming `context` lookup and reuse the existing diff.

## Establish evidence

- Confirm the relevant inputs, branches and ordering in current source. Treat indexed parameters, bindings, candidates and `likely` relationships as leads about runtime behavior.
- Before changing a shared signature, field or data shape, locate its producers and affected consumers, including relevant forwarding, exports or registrations. When changing a value's type, read the receiving signature at the call you will change. Report material gaps in the evidence.

Start the requested edit once you know the entry point, the operation to change and the consumers that constrain it. When entry points converge, inspect separate paths only where inputs or behavior differ. Resume navigation when a specific gap affects the patch. Run required checks within user limits and distinguish observations from results of tests actually run. Use [graph-bugfix](../graph-bugfix/SKILL.md) for diagnosis and requested repairs.
