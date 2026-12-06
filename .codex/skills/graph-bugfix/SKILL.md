---
name: graph-bugfix
description: >-
  Diagnose bugs and implement requested fixes with source evidence and regression
  checks. Use SymbolTrail MCP first for missing indexed relationships. Excludes
  diff-only review and standalone test generation.
---

# Diagnose and fix a bug

Use [graph-orchestrator](../graph-orchestrator/SKILL.md), unless already loaded, for MCP-first navigation, source reads, evidence requirements and continuations. Diagnosis alone does not authorize project edits; steps 3–4 apply only to a requested repair. Reproductions and regressions exercise the affected layer's public entry point.

1. Establish expected versus observed behavior, inputs, and relevant event order. Reuse an existing reproduction; add an isolated reproduction when permitted and needed to establish the violation. If reproduction is unavailable or verification is excluded, record the alternative evidence and limitation.
2. Trace the relevant behavior to the concrete operation and conditions that violate the contract. A discovered target, indexed edge or forwarding step alone does not establish the cause.
3. For a requested fix, correct that cause while preserving the remaining contract. Select neighboring inputs, error paths, or event orderings affected by the cause. Do not relax requirements or expected results to make checks pass.
4. When verification is permitted, verify the implemented fix using a regression that distinguishes faulty and corrected behavior. Reuse an existing check when it already does so. Show the original failure and corrected result where practical, with isolation that preserves unrelated work; run required project checks. If verification is unavailable or excluded, report the missing proof. A diagnosis-only request does not require writing a regression.

   If the fix changes indexed relationships and verification depends on them, wait for the relevant watch update or rebuild the affected index, then rerun the targeted MCP query. Current source in a card can coexist with stale links. If the index cannot be refreshed, report which relationships remain unverified.
