# Shape card

Inventory recorded call names/forms, without resolving a common target: equal names can refer to different declarations, and aliases can have different recorded names. Use `callers` for one declaration's consumers. Shape supplies snippets without enclosing bodies; argument behavior requires surrounding source.

`argsCount` is recorded args length, not JavaScript arity; 0 selects empty recorded args. Object and form match exact recorded strings; a shortened heading needs the full form. `isNew: false` selects non-constructor calls.

The first logical page selects up to 16 places per form, including explicit form selections. One address tail continues all unfinished forms, narrowing to one when only it remains unfinished. Manual `more` form strings or `all` bypass the overview cap. Form headings are explicitly shortened after 240 characters.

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

`foo() 17` counts that repo's form sites; `a.js 16` counts displayed file sites. A single site stays beneath its file with `call`: `3:1 call foo(a)  foo(a)`.

A form uses argument identifiers, omitting expressions such as object literals and nested calls; inspect their source snippets.

Coordinate packing stays within the full recorded form and indexed parent, even with hidden parent labels. Shortened headings do not identify equivalent forms.

The header counts the full filtered selection; per-form `selection` counts sites across repos. Overview coverage counts complete forms, including those beyond the page.

Grouping uses recorded forms, not semantic equivalence, independently of current snippets/cache lifetime. Source-only edits can refresh snippets without changing indexed forms; inspect the call before concluding it still matches. Unmatched `form` gives `0 calls`. Manual `more` narrows delivered places while the header retains the original query total; zero describes only selected indexed calls.
