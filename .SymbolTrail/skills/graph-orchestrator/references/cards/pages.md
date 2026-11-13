# Pages and continuations

Tool-specific manual `more` selectors and page limits stay in each card.

- `page` continues content or indexed items in its scope. Copy the supplied one-element `queries` call unchanged, including method, selectors, `repo` and `more`. Never reconstruct cursors. Keep the latest token per unfinished scope; following one leaves others valid.
- `page:3.` continues the full text of one logical selection page, including source blocks and individual lines. It preserves the original selector or `page:2.` address position and a content digest. Elements render full logical pages; oversized text is delivered in fragments. Complete lines are preferred; oversized lines split by UTF-16 position without breaking surrogate pairs.
- Content tails precede address tails. Every continued fragment, including the final one, retains delivery positions and its source pointer when applicable. Completed address summaries are omitted independently; a content tail can still remain. Address commands stay whole but can span several final fragments. Keep the last content continuation pending until all required commands arrive, even when address selection is complete. Exhaustive enumeration finishes content and address pages in every required scope; behavior questions can skip unrelated remaining content once supported.
- `page:2.` binds indexed position/scope to method, query, publication and ordered selection. Its address page can itself need content continuations.
- Both cursor kinds survive model-cache expiry/backend restart with the same index; content tails also require unchanged rendered text. Replaying content starts at the same character position, though batch versus one-element allowance can change fragment size. Reconstruct text from reported delivery positions; summaries are not source.
- Malformed/unsupported cursors yield `invalid-input`; restart the original query. Example cursors are illustrative, not usable tokens.
- Changed query, publication, ordered selection or text format requires the supplied `restart`; do not mix old/new pages. Content digests also detect source-only changes and require restart. Restart retains selectors and drops the cursor.
- `open` changes target/selection and is optional unless needed. Where supported, manual `more: "all"` starts at the beginning rather than continuing.
