---
name: graph-orchestrator
description: >-
  Investigate code behavior and dependencies with SymbolTrail MCP as the primary
  source of indexed declarations and relationships. Use for code navigation and
  investigation across declarations.
---

# Investigate code

Analysis is read-only; implement changes only when requested, with permitted verification.

## Choose the next step

- Establish the requested result and scope. Before each request, identify the missing fact. Reuse valid answers unless relevant source or index evidence has changed.
- Use SymbolTrail first for missing indexed declarations, targets, consumers and structural facts at every unresolved step. When the user requests MCP, use it for supported operations.
- If an address is known and only source is missing, read it directly under the rules below. Do not use `find`, `callers` or `callees` merely to obtain that body. An import/reexport can establish a binding without establishing behavior or other consumers.
- Use text search for configuration, string registrations, code outside the index, or a specific link left unresolved by an appropriate MCP query. If MCP is unavailable or lacks the required capability, report that limitation and use permitted fallback tools only for the missing evidence. Do not replace indexed navigation with a custom repository scanner.
- Continue until material gaps are resolved or excluded by evidence. Report remaining gaps only when evidence is unavailable, task constraints prevent investigation, or the code cannot determine the answer.

Reuse directories, instruction paths and search results. Batch independent missing reads with known paths; do not guess dependent targets.

## Read source and complete searches

- Before any source read, subtract text already delivered by MCP, user input or filesystem tools from the needed repo/file ranges. Reuse supplied bodies and bindings; do not reread covered text for confirmation, citations, line numbers or presentation.
- Count only delivered text: headers/pointers establish no source coverage, snippets cover their displayed text, and split lines remain incomplete. Invalidate affected coverage only after relevant source changes or loss of needed content from the available context.
- Fetch only missing necessary ranges, bounded and numbered on the first read. Follow a supplied content continuation containing needed source or commands before retrieving that content elsewhere.
- For exhaustive enumeration, finish content and address pages in every required scope, including grouped-hit and overview coverage. A completed address selection, whose summary is omitted, does not excuse undelivered required content. For behavior questions, unrelated remaining content can be skipped once the answer is supported. Selection/delivery completeness does not establish full dependencies or runtime behavior.
- Copy supplied queries-wrapped `page`/`open`/`restart` calls unchanged. Track unfinished scopes independently and keep publications separate.

## Select a tool

All eight tools and CLI use `{ queries: [{ ... }] }`: 1–8 selections of one method. Batch independent known targets; otherwise use one. Follow the live client schema. If it differs, use supported arguments and report any capability gap; do not invent parameters or retry the same invalid request unchanged. A local CLI does not establish an active MCP connection.

- `find`: locate an unknown target, not declaration-body retrieval; a single eligible hit can open callers. `map`: inspect an area needed by the task.
- `callers`: consumers and incoming calls by indexed target identity, with enclosing source when available. A known declaration or call/reference occurrence can be selected directly; otherwise locate it first. `callees`: outgoing calls and indexed targets of a selected body.
- `shape`: calls selected by recorded name/form, not by target declaration; supplies snippets without enclosing bodies. Use for name/form inventories, not declaration-specific consumer coverage. `dead`: dead-code candidates; `cycles`: import cycles.
- `review`: changed declarations/external sites with raw diff. Reuse the diff; if affected targets are also known, request only missing relationships.

Before the first SymbolTrail request, ensure [basics](references/cards/common.md) is loaded. Before first using a method, ensure `references/cards/<tool>.md` is loaded. Load other references only for the next operation or an actual returned format; do not preload cards for possible later steps. If another format appears, load its card before interpreting it; `find` can return callers. Load [pages](references/cards/pages.md) when following a continuation. Reuse available references; reload only changed or unavailable content.

## Establish evidence

Separate indexed links, source-confirmed behavior and hypotheses. Parameter/type declarations, binding pointers, candidates and `likely` do not prove runtime implementations.

Trace relevant calls, arguments, returns and external bindings to source-confirmed behavior. Resolve indirect implementations through their producers, consumers and conditions. A binding or forwarding step alone does not establish the result.

In impact analysis, close a branch only when source excludes the affected case or proves that the behavior is unaffected. Otherwise continue under the same evidence requirements.

For public contract changes, inspect affected declarations, relevant forwarding, exports, registrations and consumers beyond edited files. Include deleted/renamed declarations. Missing pointers do not prove safety. Confirm use before deleting dead candidates and consequences before treating cycles as bugs.

Before reporting a multi-step execution path:

- Verify every transition and preserve intermediate steps required by the requested level of detail.
- Check that the transitions are compatible under the same inputs, branch conditions, execution order and intervening state changes.
- Build diagrams and scenarios from the same verified transitions.
- Resolve contradictions using source evidence or targeted execution. Report unresolved paths as uncertain.

Individually valid edges do not establish a valid execution path.

Run required checks within user limits; reuse results until relevant code, configuration or environment changes. Additional checks must resolve material uncertainty in the request. Distinguish source reasoning, tests read and tests executed. Use [graph-bugfix](../graph-bugfix/SKILL.md) for diagnosis and requested repairs.

## Respect publication boundaries

Links are indexed; verified current declarations can supply signatures, end lines and bodies without refreshing those links. Watch/filegraph updates links; repeating queries or restarting pages does not reindex. Keep repositories distinct and do not combine conflicting source/index evidence into a confirmed path.
