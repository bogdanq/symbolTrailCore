# SymbolTrail

SymbolTrail строит локальный индекс связей JavaScript и TypeScript. Индекс может включать несколько репозиториев. Исследовать вызовы, импорты и зависимости можно через MCP, CLI или веб-интерфейс.

[Документация](https://bogdanq.github.io/symbolTrail/)

## Установка

Нужны Node.js с npm и Git.

### Пакет из npm

Установи опубликованный пакет. Команду `symboltrail` можно запускать из любой папки.

```sh
npm install -g symboltrail
```

### Клон репозитория

Установи зависимости. Команды `npm run` из этого README выполняются из корня клона.

```sh
cd /path/to/SymbolTrail
npm run install:all
```

## Первый запуск

Передай путь к проекту, который хочешь исследовать. После индексации запусти веб-интерфейс и открой адрес из терминала.

### Пакет из npm

```sh
symboltrail index /absolute/path/to/project
symboltrail ui
```

Для автоматического обновления индекса запусти `symboltrail watch` в отдельном терминале.

### Клон репозитория

```sh
npm run filegraph -- /absolute/path/to/project
npm run ui
```

Для автоматического обновления индекса запусти `npm run filegraph:watch` в отдельном терминале.

### Выбор индекса

- **Пакет из npm** хранит `index-roots.json` и базы в `~/.SymbolTrail`.
- **Клон репозитория** использует свою папку `.SymbolTrail`. В ней уже описан набор для текущего проекта.

В `index-roots.json` поле `active` выбирает набор по имени `db[].root`. Для разового переключения задай `FILEGRAPH_SET` перед командой. После переноса каталога проверь пути проектов в `db[].roots[].path`.

### Дополнительные данные

- `--blame` добавляет историю строк и данные коммитов для поиска по `issue` и `sha`.

## Подключение агента

`setup` настраивает MCP и копирует навыки в проект, указанный через `--project`. В `--agent` можно указать `codex`, `cursor`, `gigacode`, список через запятую или `all`.

После настройки перезапусти редактор или сессию агента.

### Пакет из npm

Команда создает каталог `~/.SymbolTrail/index-roots.json`, в нем хранится конфиг индексов и базы данных, дальше все команды `symboltrail` работают именно с ним

```sh
symboltrail setup --project /absolute/path/to/project --agent gigacode

# Для переноса опенспек конфига
symboltrail setup --project /absolute/path/to/project --agent gigacode --openspec
```

Для ручного запуска сервера по stdio используй `symboltrail mcp`. Параметры установщика выводит `symboltrail setup --help`.

### Клон репозитория

```sh
npm run setup -- --project /absolute/path/to/project --agent gigacode

# Для переноса опенспек конфига
npm run setup -- --project /absolute/path/to/project --agent gigacode --openspec
```

## CLI

Один вызов CLI возвращает текстовую карточку. В примерах используется `symboltrail query`. При запуске из клона передавай то же выражение через `npm run mcp:cli --`.

```sh
# Справка
symboltrail query --help

# Поиск по имени; для поиска по смыслу используй q: "фраза" и индекс с векторами
symboltrail query 'find({ queries: [{ name: "foo" }] })'

# Потребители символа
symboltrail query 'context({ queries: [{ file: "a.js", symbol: "foo", direction: "incoming" }] })'

# Исходящие вызовы
symboltrail query 'context({ queries: [{ file: "a.js", symbol: "foo", direction: "outgoing" }] })'

# Область проекта
symboltrail query 'map({ queries: [{ prefix: "code-index" }] })'

# Циклы импортов
symboltrail query 'cycles({ queries: [{}] })'

# Кандидаты в неиспользуемые объявления
symboltrail query 'dead({ queries: [{}] })'

# Связи изменённых объявлений и git diff для указанных файлов
symboltrail query 'review({ queries: [{ files: ["a.js"] }] })'
```

```sh
# Аналогично командам через symboltrail query
npm run mcp:cli --help

npm run mcp:cli 'find({ queries: [{ name: "foo" }] })'
```

- Путь `file` считается от корня исходников. При `sourceRoot: "src"` файл `src/a.js` задаётся как `a.js`.
- Для выбора репозитория передай `repo` с именем из `roots[].name`.
- В `queries` допустимы 1–8 запросов одного метода. Если ответ содержит `page`, скопируй вызов продолжения без изменений.
