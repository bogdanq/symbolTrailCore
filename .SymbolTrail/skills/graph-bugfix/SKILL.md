---
name: graph-bugfix
description: >-
  Diagnose bugs and implement requested fixes with source evidence and regression
  checks. Use SymbolTrail MCP first for missing indexed relationships. Excludes
  diff-only review and standalone test generation.
---

# Diagnose and fix a bug

Use [graph-orchestrator](../graph-orchestrator/SKILL.md) for indexed links and source reads. Steps 3–4 apply to a requested repair. Exercise the affected layer's public entry point in a reproduction or regression.

1. Establish expected versus observed behavior, inputs, and relevant event order. Reuse an existing reproduction; add an isolated reproduction when permitted and needed to establish the violation. If reproduction is unavailable or verification is excluded, record the alternative evidence and limitation.
2. Trace the failing path to the decision that causes the result. If entry points share that decision, use it for the fix and inspect the differences that can affect behavior.
3. Apply the [contract check](../graph-orchestrator/SKILL.md#establish-evidence) and make the edit. Use delivered source and investigate a new consumer only when its contract affects the change. Adjust expectations for intentional behavior changes.
4. When verification is permitted, reuse a regression that distinguishes faulty and corrected behavior or add one through the affected entry point. Isolate the original failure and corrected result where practical. Run required project checks and report any verification limits.

   If the fix changes indexed relationships and verification depends on them, wait for the relevant watch update or rebuild the affected index, then rerun the targeted MCP query. Current source in a card can coexist with stale links. If the index cannot be refreshed, report which relationships remain unverified.
