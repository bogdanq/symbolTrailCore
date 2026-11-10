# Shape card

`shape({ queries: [{ name: "foo", argsCount: 0 }] })`

`argsCount` is recorded args length, not JavaScript arity; 0 selects empty recorded args. Object and form match exact recorded strings; a shortened heading needs the full form. `isNew: false` selects non-constructor calls.

The first logical page selects up to 16 places per form, including an explicit form selection. One address tail continues all unfinished forms, narrowing to one form when only that form remains unfinished. A manual `more` form string or `all` bypasses the overview cap. Full snippets continue through content tails before the address tail is exposed. Form headings remain explicitly shortened after 240 characters.

Read [basics](common.md) for unfamiliar notation/shared budgets.

Example (one form still has a remaining place; schematic cursor, copy the actual returned call):

```text
foo  18 calls · 2 files
argsCount 0
selection · total 18 · start 0 · shown 17 · remaining 1 · partial
selection · partial (1/2 scopes complete)
  foo()  17
    a.js  16
      run:4:10-23 function run()
        5:3 6:3 7:3 8:3 9:3 10:3 11:3 12:3 13:3 14:3 15:3 16:3 17:3 18:3 19:3 20:3  foo();
    selection "foo()" · total 17 · start 0 · shown 16 · remaining 1 · partial
  new foo()  1
    b.js  1
      1:5 call new foo()  new foo();
    selection "new foo()" · total 1 · start 0 · shown 1 · remaining 0 · complete
page shape({ queries: [{ argsCount: 0, name: "foo", more: "<opaque cursor>" }] })
```

`foo() 17` counts the form's sites in that repository; `a.js 16` counts displayed sites in the file. One site stays beneath its file with `call`: `3:1 call foo(a)  foo(a)`.

A form uses argument identifiers. Argument expressions such as object literals and nested calls are not encoded in that form; inspect the source snippet for them.

Coordinate packing stays inside the full recorded form and indexed parent, including when the parent label is hidden. A shortened heading does not identify equivalent forms. Shape adds no body blocks.

The header counts the full filtered selection; per-form `selection` counts that form across repositories. Overview coverage counts complete forms, including forms beyond the page.

Grouping uses recorded call forms, not semantic equivalence, independently of current snippets and cache lifetime. A source-only edit can refresh the displayed code without changing the indexed form; inspect the call before concluding it still matches. An unmatched `form` filter gives `0 calls`. Manual `more` narrows delivered places while the header keeps the original query total; a zero result describes only the selected indexed calls.
