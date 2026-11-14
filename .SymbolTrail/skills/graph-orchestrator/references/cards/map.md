# Map card

Select an area by snapshot-relative file/folder `prefix` or semantic `q`; nonempty prefix wins, explicit repo overrides q's repo. File/lang in q constrain area selection, not its resulting overview. No suitable semantic data yields `no-semantic`.

- `doors`: declarations targeted by production calls from outside the area; `fanIn` counts those calls.
- `inside`: declarations targeted by production calls from within the area; `fanIn` counts those calls.
- `neighbors`: incoming/outgoing import/reexport file edges, including tests and other repos; counts are edges, not runtime calls.
- `hotspots`: production files ranked by distinct blame shas, not runtime activity.

Doors/inside omit declarations without corresponding calls; barrels point to declaration files. Same-named declarations retain identity; each declaration is one overview row. Map is not a complete declaration inventory and supplies no source/snippets. Missing sections do not prove absent relationships.

Sections have independent first-page caps and continuations. `selection "doors"` counts across repos before grouping; `doors 1 of 3` is shown/total for one repo on that page. Complete each required section separately; its page selects all remaining rows and pins the area without repeating semantic search. Manual `all` restarts all sections without row caps. Other manual values are invalid except legacy section offsets; prefer supplied transitions.

Explicit repo limits the target area; calls from other loaded repos still contribute to doors. Without repo, matching paths across loaded repos form one area, so calls between them count as inside. Declaration groups identify the target repo.

Only the initial overview includes optional search hints and an `open callers` transition to the first door, with repo/disambiguation retained. Section pages omit it and other sections' banners; a first-door transition does not enumerate all doors.
