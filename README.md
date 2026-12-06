# SymbolTrail Граф знаний о вашем коде для ИИ-агентов

SymbolTrail — это локальный инструмент, который превращает JavaScript- и TypeScript-проекты в подробную карту (граф знаний). Он связывает функции, типы и зависимости воедино, причем работает это даже в рамках множества репозиториев.

Через протокол MCP (Model Context Protocol) ИИ-агент получает идеальный контекст для любой задачи: находит нужную реализацию, прослеживает цепочки вызовов и точно оценивает, какие части проекта затронет ваша правка.

Всё работает локально, данные не уходят на сторону. При этом вы можете исследовать тот же граф вручную через CLI или веб-интерфейс.

[Документация](https://bogdanq.github.io/symbolTrail/)

## Установка

Нужны Node.js 20+ с npm и Git. Команды выполняются из корня SymbolTrail.

Установка зависимостей

```sh
cd ~path_to/symbolTrail
npm run install:all
```

## Первый запуск

В `.SymbolTrail/index-roots.json` проверь абсолютные пути `db[].roots[].path`:
после переноса они могут указывать на прежнюю папку. Поле `active` выбирает
набор по имени `db[].root` (по умолчанию там есть индекс, который настроен на текущий проект).

```sh
# Собрать индекс активного набора без векторов и сбора blame
npm run filegraph

# Открыть интерфейс; адрес появится в терминале
npm run ui
```

Дополнительные режимы запуска:

```sh
# Следить за изменениями и обновлять индекс; запускать в отдельном терминале
npm run filegraph:watch

# Индексировать указанный проект вместо активного набора
npm run filegraph -- /absolute/path/to/project

# Выбрать другой набор из index-roots.json
FILEGRAPH_SET=my-project npm run filegraph

# Построить индекс с векторами для поиска по смыслу; модель загрузится при запуске
npm run filegraph -- --vectors

# Дополнительно собрать git blame и метаданные коммитов для поиска по issue / sha
npm run filegraph -- --blame

# Запустить MCP-сервер по stdio
npm run mcp
```

Для CLI и MCP другой набор выбирается так же: `FILEGRAPH_SET=my-project` перед
командой. Без этой переменной используется `active`.

Сбор blame включается только флагом `--blame`. Его можно сочетать с `--vectors`
и передавать в `npm run filegraph:watch -- --blame`, чтобы обновлять эти данные
при наблюдении за файлами.

## Подключение агента

```sh
# Путь к проекту, из которого будет запущен индексатор (например главный пакет, модуль, проект)
npm run setup -- --project /absolute/path/to/project --agent gigacode
npm run setup -- --help
```

Вместо `gigacode` доступны `codex`, `cursor`, список через запятую или `all`.
По умолчанию установщик копирует навыки и настраивает MCP. Добавь `--openspec`,
чтобы также перенести `openspec/config.yaml` и `openspec/schemas/` со схемами и
шаблонами. При конфликте установщик укажет пути для ручного объединения.
После настройки перезапусти редактор или сессию агента.

## CLI

Один запуск выполняет одну команду и возвращает текстовую карточку.
Путь считается от корня исходников
индекса: при `sourceRoot: "src"` файл `src/a.js` задаётся как `a.js`.
Для выбора репозитория добавь `repo: "имя"` из `roots[].name`.

```sh
# Справка
npm run mcp:cli -- --help

# Поиск по имени; для поиска по смыслу используй q: "фраза" и индекс с векторами
npm run mcp:cli -- 'find({ queries: [{ name: "foo" }] })'

# Потребители символа
npm run mcp:cli -- 'callers({ queries: [{ file: "a.js", symbol: "foo" }] })'

# Исходящие вызовы
npm run mcp:cli -- 'callees({ queries: [{ file: "a.js", symbol: "foo" }] })'

# Область проекта
npm run mcp:cli -- 'map({ queries: [{ prefix: "code-index" }] })'

# Циклы импортов
npm run mcp:cli -- 'cycles({ queries: [{}] })'

# Кандидаты в неиспользуемые объявления
npm run mcp:cli -- 'dead({ queries: [{}] })'

# Связи изменённых объявлений и git diff для указанных файлов
npm run mcp:cli -- 'review({ queries: [{ files: ["a.js"] }] })'
```

В `queries` допустимы 1–8 запросов одного метода. Если ответ содержит `page`,
скопируй вызов продолжения из него без изменений.

## Структура

```text
.SymbolTrail/
  index-roots.json          пути проектов и активный набор
  skills/                   навыки агентов и справочники
  db/<набор>/index.sqlite    создаётся после индексации
src/
  index.ts                  запуск индексатора
  cli/                      аргументы, логи и watch
  code-index/               файловый граф, факты, Git и конвейер в run/
  sqlite/                   чтение и запись SQLite
  mcp-graph/                MCP-сервер, карточки и CLI в cli/
web/ui/
  src/                      веб-интерфейс
  server/                   HTTP API интерфейса
  vite.config.ts            запуск Vite и API
setup/                      установка навыков и MCP
tests/                      проверки
openspec/                   конфигурация и схемы OpenSpec
package.json                команды и зависимости
```

## Документация разделов

- [Intra: разбор одного файла](src/code-index/lang/README.md) — `src/code-index/lang/`.
- [Файловый граф и индекс](src/code-index/README.md) — `src/code-index/` и `src/index.ts`.
- [MCP и CLI](src/mcp-graph/README.md) — `src/mcp-graph/`.
- [База индекса SQLite](src/sqlite/README.md) — `src/sqlite/`.
