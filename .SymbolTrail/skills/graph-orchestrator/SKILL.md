---
name: graph-orchestrator
description: >-
  Trace code behavior and dependencies, using SymbolTrail MCP for unresolved indexed
  relationships. Use for graph analysis, code navigation, and investigation
  across declarations.
---

# Investigate code

Analysis is read-only; implement requested changes with permitted verification. Loading this skill alone requires no SymbolTrail call.

## Choose the next step

- Before any lookup, check the conversation history for the same tool, repo/file/symbol, and parameters. Reuse valid answers; request only missing data or a continuation unless the source or index has changed.
- Treat actually delivered numbered `source` lines as source already read for their repo/file/ranges. A block header can describe lines that continue in later delivery fragments; finish needed content tails before treating the block as complete. Before individual or batched source reads, reuse delivered ranges and read only what is missing; do not reread a whole file to obtain missing imports or surrounding code. Reread covered ranges only after relevant source changes or incomplete delivery. Pointers and inline snippets do not establish coverage of a complete body.
- SymbolTrail resolves missing targets/consumers or requested indexed facts: call forms, area structure, dead candidates, cycles. Supplied imports or `export { x as y } from "./b.ts"` establish that binding; do not reread/query to confirm it. Bodies/other consumers may still be missing. Missing coordinates, signatures or return types alone do not justify SymbolTrail; zero calls is valid.
- After each result, identify what it establishes, its limits, and the questions still material to the request. Choose further reads, queries, and relationship tracing from those gaps. Resolve each gap with evidence, establish why it does not affect the task, or report its effect as a limitation. Finish with evidenced claims and required checks complete or their limits reported. Suggested transitions are optional.
- If a call resolves to a type/interface member or parameter and its runtime target matters, trace actual arguments via `callers` of the enclosing function. If `callers` instead shows a function stored in an object passed to another function, inspect that consumer's `callees`. Reuse existing evidence and verify relevant branches and intervening writes before claiming a concrete implementation.
- In impact analysis, close a branch when source proves all its paths bypass the changed case. For an `undefined` change, a wrapper always substituting its own default closes that branch; continue if any path can forward `undefined`.

Reuse directories, instruction paths and search results. Batch independent missing reads with known paths; do not guess dependent targets.

## Select a tool when needed

All eight tools and CLI use `{ queries: [{ ... }] }`: 1–8 selections of one method; batch independent known targets, otherwise use one. Follow the live client schema. Missing `queries` means a server-version mismatch: report it, use native reads/search where sufficient and identify relationship evidence requiring reconnection/update. Do not retry incompatible arguments or assume the local API is active.

- `find`: unknown target by name, phrase or indexed location; `map`: an area needed by the task.
- `callers`: missing relevant consumers, or file declarations without symbol; `callees`: unresolved outgoing targets.
- `shape`: recorded call forms; `dead`: dead-code candidates; `cycles`: import cycles.
- `review`: changed declarations/external sites with raw diff. Reuse the diff; if affected targets are also known, request only missing relationships.

Text search covers configuration, string registrations, new files, unavailable indexes and unresolved links. Finish needed content continuations, then read missing declaration ranges or unavailable source; complete bodies can still lack external bindings.

For unfamiliar selectors/limits, read only `references/cards/<tool>.md`. For unfamiliar shared input/response notation, read [basics](references/cards/common.md) once and the actual format's card (`find` can return callers). Read [pages](references/cards/pages.md) for continuations/manual `more`, [source](references/cards/source.md) for unfamiliar source/omission details; skip other references.

## Establish evidence

Separate indexed links, source-confirmed behavior and hypotheses. Calls, imports, callback bindings, returns, registrations and IPC differ. Parameter/type declarations and `likely` do not prove runtime implementations. Trace return structure and actual use for `const { res } = foo()`.

For public contract changes, inspect exact declarations and relevant forwarding, barrels and registrations. Review includes deleted/renamed declarations and consumers outside each element's reviewed files. Missing pointers do not prove safety. Confirm use before deleting dead candidates and consequences before treating cycles as bugs. Use [graph-bugfix](../graph-bugfix/SKILL.md) for diagnosis/requested repairs.

Run required checks within user limits; reuse commands/results until relevant code/configuration/environment changes. Extra assertions must resolve material uncertainty in the request, without peripheral expansion after acceptance criteria are established. Distinguish source reasoning, tests read and tests executed.

Before reporting a multi-step execution path:

- Verify every transition and preserve intermediate steps required by the requested level of detail.
- Check that the transitions are compatible under the same inputs, execution order, and state changes.
- Build diagrams and scenarios from the same verified transitions.
- Resolve contradictions using source evidence or targeted execution. Report unresolved paths as uncertain.

**Individually valid edges do not establish a valid execution path.**
If you cannot verify the continuity of a path, explicitly state which
link is missing or contradictory, rather than guessing.

## Respect publication boundaries

Links are indexed; snippet freshness depends on branch/cache. Verified current declarations can supply signatures, end lines and `source` without refreshing links. Watch/filegraph updates links; repeating queries/restarting pages does not reindex. Keep repositories distinct.

Copy supplied queries-wrapped `page`/`open`/`restart` calls unchanged. Track unfinished scopes independently; read needed pages without mixing publications.
