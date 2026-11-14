# Review card

Each query element's `files` share one review scope; elements are independent. Files may span repos. Raw diff is `git diff HEAD`; untracked content is absent and must be read separately when needed. Review supplies evidence, not an agent verdict. `more` accepts supplied opaque content continuations only, not manual subsets or `all`.

Ambiguous relative paths return file candidates; choose repo or an unambiguous absolute path. Git diff header paths are Git-root-relative, while pointers use snapshot-relative ids; subdirectory snapshots can make these differ.

```text
foo a.js:10:10-12
 b.js
  bar:4:10-7
   5:3@51-56 6:3@60-65 call
```

The first declaration is affected; children are consumers outside this element's reviewed files, grouped by file/parent. Coordinates can share a row but retain separate indexed call ranges/parents. The outer repo scopes consumers; repo on a declaration row identifies its target. Source blocks can supply external parents and used bindings. Reviewed files get raw diff without additional body/binding blocks.

`not-indexed` means absent from the snapshot; `no-diff` means Git found no diff for an indexed file (mode-only and other non-text diffs still appear). `review-error` means Git failed, not a clean file. Common delivery/error rules apply.

`context omitted … reasons unavailable` counts distinct requested ranges/repo+file pairs whose current source could not be verified/read. Inspect needed ranges separately; long verified code uses continuations. External pointers remain even when source is unavailable.

Binding pointers identify aliases used by external calls. Imports can be pointers for deleted declarations or names introduced by the diff; ordinary body edits need not report them. For removed declarations absent from the snapshot, name-search fallback can contain unresolved/same-named hits: verify their relationship before treating them as consumers. Snippets are current at delivery; relationships remain indexed.
