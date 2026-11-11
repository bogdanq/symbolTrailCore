# Review card

One element's files share a review scope; elements are independent reviews. `more` accepts supplied opaque content continuations, not manual subsets or `all`. Raw diff is `git diff HEAD`; untracked content is absent and must be obtained separately when needed.

Ambiguous relative paths yield `invalid-input: files` with candidates; specify `repo` or an unambiguous absolute path. Unknown repos yield `invalid-input: repo`. One files array can span repositories.

All review text shares the common delivery budget; there is no separate per-element code/snippet cap or address-page selection limit.

Review supplies raw diff and structural pointers, not an agent review verdict.

`not-indexed`: file absent from the snapshot. `no-diff`: Git returned no diff for an indexed file; non-text diffs such as mode-only changes are still supplied. `review-error`: Git could not supply the diff, not proof of a clean file. `response-too-large`: delivery failed, including Git output-buffer overflow. Error cards do not establish completeness.

External-pointer/source excerpt (the preceding raw diff is omitted):

```text
foo  a.js:10:10-12
  b.js
    bar:4:10-7
      5:3@51-56 6:3@60-65 call
source b.js
  1
    1  import { foo } from "./a.js";
  4-7
    4  function bar() {
    5    foo();
    6    foo();
    7  }
```

The first location is the affected declaration; children are consumers outside that element's reviewed files, grouped by file and parent. A single consumer is `b.js:2:1 call foo`. Equal external-use tails can share coordinates without snippets. Each keeps its indexed range, e.g. `5:3@40-45 6:3@50-55 call`; distinct indexed parents stay separate even with equal labels. Review retains `@start-end` call ranges alongside available name coordinates. Source blocks supply external parents and used bindings.

Reviewed files get raw diff without additional body or binding-source blocks.

`context omitted · ranges 12 · files 4 · reasons unavailable` summarizes unverifiable/unreadable current source and reminds the agent to inspect needed indexed usage/parent ranges. Counts cover distinct requested ranges and repo/file pairs. Only unavailable context is omitted, not long verified code. External sites remain even when source is unavailable; complete delivery does not establish complete binding discovery.

The outer repo scopes consumers; `repo NAME` on a declaration row identifies its target repo. Binding pointers identify aliases used by external calls. Imports are pointers for deleted declarations or names introduced by the diff; ordinary body edits need not report them.

Git header paths are Git-root-relative; pointer paths are snapshot ids and can differ for subdirectory snapshots. The diff is not rewritten. Snippets are read from current files at delivery; source verification/index freshness follow basics. For removed declarations absent from the snapshot, name-search fallback can include unresolved calls and same-named hits; verify their relationship before treating them as proven consumers.
