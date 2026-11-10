# Review card

`review({ queries: [{ files: ["a.js"] }] })`

Files within one element share a review scope; different elements are independent reviews. A supplied opaque content continuation is accepted in `more`; manual subsets and `more: "all"` are not supported. The raw diff is `git diff HEAD`; untracked content is absent and must be obtained separately when needed. Long diffs and external context continue through content tails instead of being discarded or truncated.

If a relative path matches multiple indexed files, the element returns `invalid-input: files` with sorted candidates; specify `repo` or an unambiguous absolute path. Unknown repository names return `invalid-input: repo`. A files array can include unambiguous absolute paths from different repositories. Snapshot order does not choose a repository.

Raw diff, declaration/usage addresses, parent bodies, snippets and summaries all share the common delivery budget. Complete logical review text can take several bounded responses; there is no separate per-element code/snippet cap or address-page selection limit.

Read [basics](common.md) for unfamiliar notation/shared budgets. Review yields raw git diff plus structural pointers, not an agent review verdict.

`not-indexed` means the file was not found in the snapshot; `no-diff` means Git returned no diff for an indexed file. A diff without text hunks, such as a mode-only change, is still supplied. `review-error` means Git could not supply the diff; it does not mean the file is clean. `response-too-large` means required delivery failed, including Git output-buffer overflow. These error cards do not establish review completeness.

External-pointer/source excerpt (the preceding raw diff is omitted):

```text
foo  a.js:10:10-12
  b.js
    bar:4:10-7
      5:3@51-56 6:3@60-65 call
source b.js:4-7
4  function bar() {
5    foo();
6    foo();
7  }
source b.js:1-1
1  import { foo } from "./a.js";
```

The first location identifies the affected declaration; its children are consumers outside that element's reviewed files, grouped by file and parent. A single consumer is `b.js:2:1 call foo`. Equal external-use tails can share a coordinate list even without snippets. Each location retains its individual indexed range, for example `5:3@40-45 6:3@50-55 call`; distinct indexed parents stay separate even when labels coincide. Review retains indexed `@start-end` call ranges alongside available name coordinates. Source blocks supply external parents and used bindings.

Reviewed files retain their raw diff and do not get additional body or binding-source blocks.

`context omitted · ranges 12 · files 4 · reasons unavailable` summarizes current source that could not be verified/read, followed by a reminder to inspect the needed indexed usage/parent ranges. Counts refer to distinct requested context ranges and repository/file pairs. Long verified code is delivered through content continuations and does not produce budget/size omissions. Unavailable code does not remove external sites; complete delivery does not establish completeness of binding discovery.

The outer repository scopes consumers; `repo NAME` on a declaration row identifies its target repository. Binding pointers identify aliases used by the shown external calls. Imports are pointers for deleted declarations or names introduced by the diff; ordinary body edits need not report imports.

Git header paths are relative to the Git root; pointer paths are snapshot ids and can differ for a subdirectory snapshot. The diff itself is not rewritten. Snippets are read from current files at delivery; source-block verification and index freshness follow basics. For removed declarations absent from the snapshot, name-search fallback can include unresolved calls and other same-named hits; verify the relationship before treating them as proven consumers.
