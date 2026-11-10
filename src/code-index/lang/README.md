# lang

Модуль разбирает один файл за проход. Он не открывает соседние файлы и не разрешает `from "..."`. `parseModule` возвращает импорты (`import` | `reexport`), узлы фактов и черновик витрины экспортов. Связи `a.js` → `b.js` и `origin` добавляет [code-index](../README.md). Внешние модули входят через `index.ts`.

В file-map поле `from` остаётся исходной строкой, а kind принимает только `import` | `reexport`. `import type` тоже создаёт ребро. Функция [`extractFacts`](javascript/facts/extract.ts) собирает decl, call, ref и type: type alias, interface и enum дают `decl`; `type Foo = { x }` создаёт `decl` для `x` с `parent` = Foo. Анонимный тип `{ x }` в аннотации, например `p?: { x: string }[]`, не создаёт объявление поля. Ссылка из type-позиции получает role `type`.

`parseModule` передаёт готовое дерево в `factsFromRoot` того же модуля, поэтому повторный вызов `parseFile` для фактов не нужен. Витрина экспортов (`fillExports`) также использует готовый разбор. За неё отвечает `file-graph`; файл повторно не читается.

## Структура

Сейчас поддерживается один язык:

```text
src/code-index/lang/
├── index.ts                                # дверь: createJavascriptPack(корень), parseModule, extractFacts
├── types.ts                                # LanguagePack
└── javascript/
    ├── parser.ts                           # язык по расширению, parseFile и запрос moduleCaptures
    ├── parse-module.ts                     # оркестрация одного разбора (`parseModule`), ModuleParse и прежние реэкспорты
    ├── module-nodes.ts                     # сбор узлов import/call/export/specifier, ambient и кэша import clauses
    ├── export-draft.ts                     # ExportDraft, его типы, emptyDraft и exportDraftFromRoot; без resolve
    ├── pack.ts                             # assembleJavascriptPack(extraResolve): расширения, extractImports, fillExports
    ├── extract-imports.ts                  # import / require / import() / export from
    ├── local-exports.ts                    # export без from — черновик своих имён
    ├── import-clause.ts                    # walkImportClause: local / importedName / syntax
    ├── import-bindings.ts                  # локальное имя → source + importedName (через clause)
    ├── parse-esm-import.ts                 # specifiers ребра: importedName, не alias
    ├── parse-require.ts                    # require("x"), деструктуризация specifiers
    ├── parse-dynamic-import.ts             # source import("./x") и синтаксический кандидат результата загрузчика
    ├── loader-expression.ts                # возвращённое выражение inline-загрузчика: скобки, await, ветвления и return
    ├── parse-reexport.ts                   # export { x } from / export * from
    ├── strip-quotes.ts
    ├── types.ts                            # Binding
    └── facts/
        ├── extract.ts                      # extractFacts / factsFromRoot, запуск обхода и уточнение symbol-тёзок
        └── walk/
            ├── ast.ts                      # классификация узлов, имена, сигнатуры и AST-диапазоны
            ├── context.ts                  # состояние обхода, области класса / this и восстановление контекста
            ├── fact-emission.ts            # FactDraft → Fact, emit / emitDecl, symbol-тёзки и точные владельцы
            ├── taken.ts                    # учтённые диапазоны: запрет повторного ref/type на том же идентификаторе
            ├── bindings.ts                 # деструктуризация и параметры → decl
            ├── value-position.ts           # диспетчер visitNode и синтаксические границы value-обхода
            ├── value-declarations.ts       # функции, методы, enum, переменные и их лексические области
            ├── value-classes.ts            # классы, явные поля и обход их инициализаторов
            ├── instance-fields.ts          # поля из первых присваиваний this, без повторного объявления явных членов
            ├── member-ownership.ts         # AST-контейнер значения, владелец члена и признак static
            ├── value-members.ts            # объекты, свойства / shorthand и привязка значений к объявлениям
            ├── value-references.ts         # value-ref: получатель, read / write и диапазон имени
            ├── value-calls.ts              # общий обработчик обычного call и new, аргументы и получатель
            ├── value-jsx.ts                # компоненты, intrinsic-теги и значения JSX-атрибутов
            ├── type-position.ts            # объявления типов и диспетчер type-позиций
            ├── type-members.ts             # свойства и методы именованных типов, вложенные контрактные объекты
            ├── type-heritage.ts            # extends / implements и признак наследования для методов
            └── type-emission.ts            # запись type-ссылки и учёт её диапазона
```

## Парсер

Для `foo(a, 1, ...xs)` парсер создаёт call с диапазонами имени `name_start`/`name_end` и полного выражения `call_start`/`call_end`. Это 0-based индексы в JS-строке с невключённым концом. Поле `args` содержит только идентификаторы; значения литералов и spread в него не входят. У каждого вызова в `a.foo(); b.foo()` свой диапазон имени.

В `<Foo />` и `<ns.Foo>` парсер выделяет имя `Foo`, а диапазон выражения охватывает открывающий тег без JSX-детей и закрывающего тега. Intrinsic-тег `<div>` остаётся ref без call-диапазонов. Диапазоны объявлений и строка fact сохраняются. Этот слой не определяет origin и движение данных.

В `parser.ts` расширения `.js`/`.jsx`/`.mjs`/`.cjs` выбирают `tree-sitter-javascript`, `.ts`/`.mts`/`.cts` выбирают typescript, `.tsx` выбирает tsx. Если JS-дерево содержит синтаксическую ошибку, например в JSX-теге `<m.default />`, парсер пробует TSX-грамматику и принимает результат только без ошибок. Корректный JS, включая сравнение `foo < bar > (baz)`, остаётся на исходной грамматике. Парсеры кэшируются по языку. Ключ кэша запросов `moduleCaptures` учитывает фактическую грамматику выбранного дерева и наличие подстроки `require` в тексте.

`parseModule(code, fileId)` один раз вызывает `parseFile` и использует выбранное дерево для сбора узлов модуля, фактов и витрины. Все потребители получают один AST, в том числе после восстановления JS через TSX:

```text
parseFile → AST
  → collectModuleNodes → ModuleNodes
      → importsFromRoot     → RawImport[]
      → exportDraftFromRoot → ExportDraft
  → factsFromRoot           → Fact[]
parseModule → { imports, facts, draft, affectsGlobalScope? }
```

`module-nodes.ts` группирует совпадения запроса: import statements, кандидаты `require` / `import()`, export statements и их specifiers. В `ModuleNodes` входят AST-узлы и общий `ImportClauseCache`. Разбор рёбер и import bindings использует один результат `walkImportClause` в пределах `parseModule`. Объекты узлов и этот кэш не сериализуются.

Модуль `export-draft.ts` строит сериализуемый `ExportDraft` из локальных имён, import bindings, именованных экспортов и реэкспортов. Поиск соседнего файла выполняет `file-graph`.

Парсер устанавливает `affectsGlobalScope`, если в файле нет верхнеуровневого import/export или есть ambient-объявление. Для неподдержанного расширения `parseModule` возвращает пустые imports/facts/draft. Функции `extractFacts` и `extractImports` можно вызывать отдельно. Прежние экспорты типов витрины и функций `emptyDraft` / `exportDraftFromRoot` доступны через `parse-module.ts`.

## Обход фактов

`factsFromRoot` создаёт `WalkContext`, запускает `visitNode`, затем уточняет symbol совпавших объявлений. Модуль [`value-position.ts`](javascript/facts/walk/value-position.ts) выбирает обработчик по типу узла. Функции, методы, enum и переменные обрабатывает `value-declarations.ts`; классы и явные поля — [`value-classes.ts`](javascript/facts/walk/value-classes.ts). Объекты, пары ключ/значение, shorthand и значения присваиваний обходит `value-members.ts`. Ссылки на значения, обычные вызовы/`new` и JSX также вынесены в отдельные обработчики.

За type-обход отвечает `type-position.ts`, в том числе за параметры, generic-типы, составные имена и `typeof`. Члены именованных типов и вложенных контрактных объектов обрабатывает `type-members.ts`. Наследование классов обрабатывает `type-heritage.ts`, а type-ссылки записывает `type-emission.ts`.

Модуль [`member-ownership.ts`](javascript/facts/walk/member-ownership.ts) определяет синтаксический контейнер значения, владельца члена и признак `static`. Для `const foo = { bar: 1 }` свойство `bar` получает `memberOf` объявления `foo`. В `function foo() { return { bar: 1 }; }` отдельный `declKind: "object"` с именем `anonymous` служит структурным владельцем `bar`, а не лексическим binding. Шаблон `{ bar }` создаёт и объявление свойства, и ссылку на внешнее значение `bar`. Поле `parent` хранит охватывающее объявление; `memberOf` указывает именно владельца члена и может отличаться от `parent`, например у функции, присвоенной `this.bar` в методе. Внутреннее имя именованного function/class expression в свойстве сохраняется отдельно в `selfName`.

Модуль [`context.ts`](javascript/facts/walk/context.ts) хранит исходник, индекс строк, известного AST-родителя, лексические области и текущий JSX-атрибут. `classDeclaration` обозначает текущий класс, а `thisDeclaration` — класс лексического `this`: стрелка наследует его, обычная вложенная функция сбрасывает. `withClassScope` устанавливает класс и охватывающее объявление, начиная новую область без унаследованного `this`. Обработчики методов и полей отдельно задают `this` для членов экземпляра. После временной смены области и родителя `finally` восстанавливает прежнее состояние. Карты `objectDeclarations` и `assignedDeclarations` связывают AST-значения с объявлениями, а `parentDeclarations` и `memberDeclarations` сохраняют точные объекты фактов до устранения коллизий symbol.

Перед обычным обходом класса [`instance-fields.ts`](javascript/facts/walk/instance-fields.ts) одним проходом тела собирает имена явных нестатических членов и parameter properties TypeScript, затем рассматривает присваивания `this.bar` в конструкторах, остальных методах и инициализаторах полей. Такой порядок выбирает первое синтаксическое объявление поля и не моделирует порядок выполнения программы. Повторное присваивание не создаёт второй decl; явный член или parameter property также подавляет синтетическое поле. Обход сохраняет лексический `this` в стрелках и не заходит во вложенные обычные функции, классы и type-узлы. Функции и классы в правой части оставляются соответствующим обработчикам объявлений.

Модуль `fact-emission.ts` объединяет `FactDraft` с этим состоянием и формирует symbol, строки, parent, memberOf и диапазоны. Уже учтённые пары `[start, end)` хранит `taken.ts`: идентификатор с decl/call/type не получает повторный ref. Shorthand отдельно записывает ссылку перед учётом идентификатора. Если начало диапазонов совпадает, а конец различается, они учитываются отдельно.

```text
factsFromRoot → createWalkContext → visitNode
  → value-declarations / value-classes / value-members
      → member-ownership
      → instance-fields (из value-classes)
  → value-references / value-calls / value-jsx
  → type-position → type-members / type-emission
value-classes → type-heritage → type-emission
  → fact-emission / taken → Fact[]
factsFromRoot → disambiguateCollidingDecls → symbol / parent / memberOf
```

Обработчики обращаются к модулям состояния, записи и учтённых диапазонов напрямую. Старые экспорты этих функций доступны через `context.ts`, а экспорты наследования и `emitType` через `type-position.ts`. Обход не обращается к TypeScript, не разрешает import-пути и не записывает origin.

Если у объявлений совпадает пятислотовый symbol, к нему добавляется шестой слот `span_start`. Поля `parent` и `memberOf` получают обновлённые symbol точных объявлений из контекста обхода. Функция `disambiguateCollidingDecls` в `fact-emission.ts` считает группы, заменяет symbol и обновляет сохранённые связи линейными проходами `O(F)`. Хвосты файла повторно не просматриваются. Если хотя бы у одного объявления группы нет span, вся группа остаётся без замены.

## Импорты

`extractImports(absPath)` возвращает `RawImport[]` с полями `source`, `specifiers`, `kind`, `line`:

- `import … from "x"` поддерживает named / default / `*`. Side-effect import получает `specifiers: ["*"]`.
- specifiers содержат имена во from: для `{ a as b }` это `a`. Их даёт `walkImportClause`, в том числе для `import type` / `{ type Foo }`.
- `line` хранит 1-based строку statement (`import_statement` / `require` / `import()` / `export … from`) в импортирующем файле.
- `nameLine` хранит строку имени во from, если она отличается от строки statement. Для `{ a as b }` берётся строка `a`, а не алиаса. Side-effect import и `import()` без имени получают только `line` statement.
- `require("x")` получает `kind: "import"`, а без деструктуризации также `["*"]`.
- `import("./x")` получает `kind: "import"` и specifiers `["*"]`. Здесь сохраняется сырой `from`. Цели origin / calls в `const m = await import("./x"); m.foo()` для `foo` определяет [code-index](../README.md).
- `export … from "x"` / `export * from "x"` получают `kind: "reexport"` и `line` из `export_statement`. Для `export { a as b } from "./a.js"` specifier содержит `b`, то есть имя экспорта, а не `a`.

Пути (`./a`, алиасы и index-файлы) разрешают `src/code-index/file-graph/resolve.ts` и `src/code-index/file-graph/path-aliases.ts`. Модуль `index.ts` подставляет `aliasResolve` в языковой пак.

Межрепозиторные `pkg`, например `@x/ui`, обрабатывает `src/code-index/file-graph/repo/`. Модуль `pkg-exports.ts` разбирает поле `exports`, а `cross-repo.ts` создаёт ребро в соседний снимок по имени пакета и по `IndexRoot.name` из `index-roots.json`, например `cpa/sub` при пакете `pp`. Импорт своего снимка по его `pkg` или `IndexRoot.name` создаёт ребро `import` внутри того же снимка без ключа `repo`: `a.ts` → `nodejs/src/b`.

Возвращаемый импорт в `foo(() => import("./b.js"))` получает `RawImport.loaderResult` типа `ImportLoaderResult`. Модуль `parse-dynamic-import.ts` собирает описание кандидата. Модуль `loader-expression.ts` проверяет, возвращается ли импорт из inline-загрузчика и является ли он единственным прямым возвратом. Эти проверки ограничены синтаксисом одного файла: принадлежность `foo` к React и цель default-экспорта здесь не определяются.

- `start`, `end`, `name` задают диапазон и исходный текст строкового литерала с кавычками. Обработчик `value-calls.ts` создаёт для него факт `ref` с `access: "read"`.
- `factory.name`, `factory.start`, `factory.member?` задают имя и позицию вызываемой фабрики. Для `foo.bar(...)` отдельно сохраняется `bar`.
- `bindingEnd?` содержит конец объявления переменной, если фабрика непосредственно инициализирует `const` с простым именем, а загрузчик прямо возвращает единственный импорт. Допускаются скобки, `as`, `satisfies` и `await`. При условных или нескольких возвратах ref сохраняются без этого признака.

Описание сохраняется вместе с сырым разбором в `file_parse`. В нём нет полей `to`, `repo` и подтверждённого `origin`. [Ленивые импорты](../README.md#ленивые-импорты) разрешают `file-graph` и `fact-graph`.

## Экспорты

`fillExports(fileMap, fileId, resolve)` заполняет `node.exports` из черновика, полученного при сборе импортов и фактов. Каждому имени соответствует `{ file, line }` файла с его объявлением. Повторно читать файл для витрины не нужно.

- Для своих `export function` / `const` / `default` / `export type` / `export interface` / `export { foo }` origin указывает на текущий файл. У `export { foo }` поле `line` указывает на объявление `foo`, а не на specifier.
- Для `export const { x } = obj` / `[x]` учитываются имена привязок: `x`, а в `{ x: y }` имя `y`. Обработка поддерживает деструктуризацию, помимо `identifier`.
- Для `export { x } from "./a"` и `export * from "./a"` origin рекурсивно находится в `a`.
- Для `import { x } from "./a"; export { x }` origin находится в `a` через `import-bindings`.
- Для `const foo = () => {}; export default foo` берётся позиция локального объявления `foo`. В случае `import foo from "./a"; export default foo` черновик содержит import-binding, который затем разрешает витрина экспортов.

## Вход в пайплайн

`createJavascriptPack` из `index.ts` вызывает `aliasResolve` и создаёт языковой пак для `buildFileGraph` и сборки снимков репозиториев. Модуль `javascript/pack.ts` получает готовый `extraResolve`. Витрина `fillExports` находится в `file-graph` и обходит file-map.

В CLI `buildRepoIndexAsync` передаёт требующие разбора файлы всех корней в общий Piscina-пул из [`run/parse/`](../run/parse/). Каждое задание вызывает `parseModule` для одного файла; парсеры и запросы tree-sitter переиспользуются внутри потока. Управление очередью находится за пределами `lang`, а сырой результат разбора используется последующими стадиями и кэшем `file_parse`. Синхронный `buildRepoIndex` сохраняет отдельный вход без пула.

После `npm run filegraph` вершины хранятся в `.SymbolTrail/db/<root>/index.sqlite`, в таблицах `file` / `file_edge`. Вершина имеет следующую форму:

```
{ id, absPath, tag?, out, in, exports }
out — я импортирую: { to, kind, specifiers, line?, nameLine?, repo? }
in  — меня импортируют: { from, kind, specifiers, line?, nameLine?, repo? }
repo — нет ключа = тот же корень; кросс-репо ставит `buildRepoIndex`, не парсер
tag — нет ключа = prod; `test` если `*.test.*` / `*.spec.*` / `__tests__` (ставит file-graph, не парсер)
```

`collectImportBindings` собирает локальное имя, importedName и source для витрины `import { x }; export { x }`. Поля origin.file / origin.symbol на call/ref заполняет [code-index](../README.md): `buildFactsMap` проходит от локального имени к importedName и затем к `to`.

Для `foo().bar()` парсер создаёт два факта `call`. Конструкции `return { bar: () => {} }` / `return { bar: function () {} }` создают decl `bar` с диапазоном самой функции без ключа свойства. Проход через `export *`, тип результата `foo()` и межрепозиторную цель `origin` метода `bar` определяет `fact-graph` с TSC. Модуль `lang` разбирает только текущий файл.

Явный анонимный возвращаемый тип `foo(): { bar: () => void }` задаёт контракт. Поле аннотации не содержит тело `bar` и не считается его реализацией. Если определению не соответствует подходящий decl, `fact-graph` оставляет цель неизвестной. Охватывающая функция `foo` не подставляется вместо неё. Это правило сопоставления индекса; синтаксический разбор и spans `lang` остаются прежними.

Поле `originResolution` добавляет fact-graph. Для `a.ts → b.ts` оно хранит источник разрешения и категорию цели: объявление, binding или контракт. Поле `Fact.binding` хранит отдельный адрес вызываемой переменной, параметра или свойства до перехода по значению. Его устанавливает тот же слой обогащения.

Этих полей нет в сыром разборе и file_parse. Чтение не восполняет недостающие сведения догадками. Синтаксические import bindings (`local`, `source`, `importedName`) входят в сырой разбор и используются отдельно.
