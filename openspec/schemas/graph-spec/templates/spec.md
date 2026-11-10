# Spec Delta

## Purpose

<!-- New capabilities only: one or two sentences (50+ characters) on what this capability is for. Delete this section for an existing capability. -->

## Signature

- signature:

<!-- Example: `foo` in `a.js`. From the `callees` header on the decl point. -->

## Return

- returnText:

<!-- From the `callees` header on the decl point. Empty for JS functions with no return type suffix. -->

## Keep

<!-- An external call the edit must preserve, confirmed in current source or outbound `callees`. Incoming callers are not outbound calls. Omit when irrelevant. -->

- `a.js:1` `call` `foo()`

## Outbound

- `foo`

## Anchor

- repo:
- file: `a.js`
- symbol: `foo`
- line:
- content_hash:

<!-- Optional observed file-byte sha256; not an MCP field. Omit if unavailable. -->

## ADDED Requirements

### Requirement: <!-- requirement name -->

<!-- requirement text -->

#### Scenario: <!-- scenario name -->

- **WHEN** <!-- condition -->
- **THEN** <!-- expected outcome -->
