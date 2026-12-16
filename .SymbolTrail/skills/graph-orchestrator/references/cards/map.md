# Map card

Select a known area by a nonempty snapshot-relative file/folder `prefix`. `.` cannot select the root. A prefix takes precedence over semantic `q`. Explicit `repo` overrides the repo in `q`. File/lang in `q` constrain only area selection. On `no-semantic`, switch to a known name, path or scoped text search.

- `doors`: declarations targeted by production calls from outside the area; `fanIn` counts those calls.
- `inside`: declarations targeted by production calls from within the area; `fanIn` counts those calls.
- `neighbors`: incoming/outgoing import/reexport file edges, including tests and other repos; counts are edges, not runtime calls.
- `hotspots`: production files ranked by distinct blame shas, not runtime activity.

Barrels point to declaration files. Same-named declarations retain identity; each declaration is one overview row. Map is not a complete declaration inventory and supplies no source/snippets. Missing sections do not prove absent relationships.

Sections have independent first-page caps and continuations. `selection "doors"` counts across repos before grouping; `doors 1 of 3` is shown/total for one repo on that page. Complete each required section separately; its page selects all remaining rows and pins the area without repeating semantic search. Manual `all` restarts all sections without row caps. Other manual values are invalid except legacy section offsets; prefer supplied transitions.

Explicit repo limits the target area; calls from other loaded repos still contribute to doors. Without repo, matching paths across loaded repos form one area, so calls between them count as inside. Declaration groups identify the target repo.

The initial overview can include search hints and a transition to the first door with its repo and declaration selector. Use [context](context.md) at the door whose relationships you need.
