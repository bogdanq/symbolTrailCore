# Pages and continuations

Use this protocol for continuations/manual `more`; tool-specific subsets and page limits stay in each card.

- `page` continues remaining content or indexed items in its scope. Copy the supplied one-element `queries` call unchanged, including selectors, `repo` and `more`; never reconstruct its cursor. Keep the latest token per unfinished scope; following one leaves the others valid.
- Opaque `page:3.` tokens continue the full text of one logical selection page, including long source blocks and individual lines. They preserve the original selector or `page:2.` address position and a content digest. Content tails are delivered before that page's address tails. A `delivery` summary counts UTF-16 characters; `selection` counts indexed items. Finish the content tail even if selection already says `complete`.
- Content continuations survive model-cache expiry and backend restart with the same index and rendered content. Replaying one starts at the same character position; batch versus one-element response allowance can change fragment size. Reconstruct the logical text by its reported positions, without treating delivery summaries as source.
- Opaque `page:2.` tokens bind indexed position/scope to method, query, publication and ordered selection. They survive model-cache expiry and backend restart with the same index. A logical address page can itself require content continuations.
- Malformed/unsupported cursor formats yield `invalid-input`; restart the original query. Example cursors are illustrative, not usable continuations for your snapshot.
- If query, publication or ordered selection changed, follow the supplied `restart` without mixing old/new pages. A content digest also detects source-only changes to its logical card and requires a restart. Restart retains selectors and drops the cursor.
- `open` changes target or selection and is optional unless needed by the task. Manual `more: "all"` starts from the beginning, rather than continuing.
