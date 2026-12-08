---
name: graph-bugfix
description: >-
  Diagnose bugs and implement requested fixes with source evidence and regression
  checks. Use SymbolTrail MCP first for missing indexed relationships. Excludes
  diff-only review and standalone test generation.
---

# Diagnose and fix a bug

Use [graph-orchestrator](../graph-orchestrator/SKILL.md) to choose between indexed lookups and direct source reads. Steps 3–4 apply to a requested repair.

1. Establish the failing input, observed outcome and expected outcome. Reuse behavior already established by the task or an existing reproduction. Reproduce through the affected entry point when permitted and needed to resolve uncertainty.
2. Read the operation that causes the result and the branches the fix must preserve. For a shared guard, use available evidence to check inputs that reach it with different state. Trace another entry point when its inputs, ordering or contract could change the patch.
3. Make the edit as soon as the source explains the faulty operation and the behavior the patch must preserve. Before changing a public contract, shared signature, field or data shape, apply the [contract check](../graph-orchestrator/SKILL.md#establish-evidence).
4. When verification is permitted, use a regression through the affected entry point that distinguishes faulty and corrected behavior. Reuse an existing test when it covers the change. Run required project checks and report verification limits.

   If the fix changes indexed relationships and verification depends on them, wait for the relevant watch update or rebuild the affected index, then rerun the targeted MCP query. Current source in a card can coexist with stale links. If the index cannot be refreshed, report which relationships remain unverified.
