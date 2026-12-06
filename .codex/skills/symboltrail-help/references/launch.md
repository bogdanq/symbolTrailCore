# Параметры запуска SymbolTrail

Команды `npm run` выполняются из корня репозитория SymbolTrail. Относительные аргументы индексатора и `setup` считаются от рабочего каталога процесса. В примерах используется синтаксис переменных окружения POSIX shell; пути с пробелами заключай в кавычки. Разделитель `--` после `npm run <команда>` передаёт следующие аргументы скрипту.

## npm-пакет

Установленный `symboltrail` запускается из любой папки. При запуске без `--project` команда `symboltrail setup` настраивает текущий каталог.

```sh
symboltrail setup --project /absolute/path/to/project --agent codex
symboltrail index /absolute/path/to/project
symboltrail watch
symboltrail query 'find({ queries: [{ name: "foo" }] })'
symboltrail mcp
symboltrail ui
```

По умолчанию каталог индексов и базы находятся в `~/.SymbolTrail`. Для существующих индексов экспортируй `SYMBOLTRAIL_HOME` с путём к их папке `.SymbolTrail`. При настройке MCP установщик записывает этот путь в конфигурацию клиента. Флаг `--openspec` дополнительно переносит конфигурацию и шаблоны OpenSpec.

## Установщик

```sh
npm run setup -- --project /absolute/path/to/project --agent codex
npm run setup -- --project /absolute/path/to/project --agent codex,cursor
npm run setup -- --project /absolute/path/to/project --agent all --index /absolute/path/to/project
npm run setup -- --project /absolute/path/to/project --agent codex --openspec
```

- `--project <путь>` — существующий целевой проект; по умолчанию репозиторий SymbolTrail.
- `--agent <список>` — `codex`, `cursor`, `gigacode`, список через запятую, `all` или `auto`. По умолчанию `auto`: существующие каталоги клиентов, а при их отсутствии все три клиента.
- `--skills-dir <путь>` — относительный каталог навыков внутри целевого проекта. По умолчанию `.<клиент>/skills`; при нескольких клиентах явный каталог общий. Абсолютный путь, корень проекта и выход за его пределы не допускаются.
- `--index <путь>` — после настройки собрать индекс указанного существующего каталога. Этот путь может отличаться от `--project`.
- `--openspec` — дополнительно перенести конфигурацию, схемы и шаблоны OpenSpec. По умолчанию выключен.
- `--help` — справка без установки.

`setup` не устанавливает npm-зависимости. Флаги `--vectors` и `--blame` относятся к индексатору; для такой сборки запускай `filegraph` отдельно.

Установщик копирует `graph-orchestrator`, `graph-bugfix` и `symboltrail-help` из `.SymbolTrail/skills/`. В целевом проекте он записывает `.codex/config.toml`, `.cursor/mcp.json` или `.gigacode/settings.json` для выбранного клиента. Конфигурация ссылается на репозиторий SymbolTrail. После его переноса повтори настройку.

С флагом `--openspec` установщик копирует в целевой проект `openspec/config.yaml` и `openspec/schemas/`. При конфликте он пропускает весь перенос OpenSpec и сообщает пути для ручного объединения. Резервные копии заменяемых навыков и файлов MCP-конфигурации сохраняются в `.SymbolTrail/setup-backups/` целевого проекта.

## Индексатор и watch

```sh
# Один корень
npm run filegraph -- /absolute/path/to/project

# Несколько корней в одном индексе; первый задаёт имя набора
npm run filegraph -- /absolute/path/to/app /absolute/path/to/library

# Дополнительные данные можно собирать вместе
npm run filegraph -- /absolute/path/to/project --vectors --blame

# Начальная сборка и обновления после сохранения файлов
npm run filegraph:watch -- /absolute/path/to/project --vectors --blame
```

Обе команды используют одинаковый выбор корней и два флага без значений:

- `--vectors` — вычислять векторы для поиска по смыслу; при необходимости загружается модель. По умолчанию выключен.
- `--blame` — собирать Git blame и метаданные коммитов для поиска по `sha` и `issue`. Для `issue` также нужна настройка шаблона задач у корня. По умолчанию выключен.

Без этих флагов обычные связи кода индексируются, но соответствующие дополнительные данные не вычисляются. Watch остаётся запущенным и завершается через `Ctrl+C` или `SIGTERM`.

У `filegraph` и `filegraph:watch` нет обработчика `--help`: не используй этот аргумент для получения справки, он не предотвращает сборку. Разбор аргументов не проверяет неизвестные флаги, а аргументы без начального `-` считает путями. Не придумывай флаги вроде `--jobs`, `--repo` или `--index`: соответствующие настройки задаются ниже.

## Выбор корней и базы

Каталог `.SymbolTrail/index-roots.json` в репозитории SymbolTrail может содержать несколько наборов. Пример одного набора.

```json
{
  "active": "my-project",
  "db": [
    {
      "root": "my-project",
      "roots": [
        {
          "name": "my-project",
          "path": "/absolute/path/to/project"
        }
      ]
    }
  ]
}
```

`db[].root` задаёт имя набора и совпадает с одним из `roots[].name`. `path` указывает каталог проекта. Необязательный `sourceRoot`, например `"src"`, задаёт корень исходников внутри проекта, от которого считаются относительные пути в запросах. После переноса проекта проверь абсолютные пути в каталоге.

Приоритет для индексатора и watch:

1. Позиционные пути после команды.
2. `FILEGRAPH_ROOTS` — список путей через системный разделитель: `:` на macOS/Linux, `;` на Windows.
3. `FILEGRAPH_REPO` — имя индекса или участника набора из `.SymbolTrail/index-roots.json`; выбирается весь содержащий его набор.
4. `FILEGRAPH_SET` — имя набора из каталога.
5. `active` из каталога.
6. Если каталога нет — `FILEGRAPH_ROOT`, иначе текущий рабочий каталог.

`FILEGRAPH_ROOT` не переопределяет существующий каталог. Неизвестное имя набора или отсутствие корректного `active` в существующем каталоге требуют исправления настройки.

```sh
FILEGRAPH_SET=my-project npm run filegraph -- --vectors
FILEGRAPH_REPO=my-library npm run filegraph:watch
FILEGRAPH_ROOTS="/path/to/app:/path/to/library" npm run filegraph
```

MCP и CLI выбирают базу через `FILEGRAPH_SET` или `active` в каталоге репозитория SymbolTrail. Переменные `FILEGRAPH_ROOTS`, `FILEGRAPH_REPO` и `FILEGRAPH_ROOT` выбирают вход индексатора; они не переключают базу чтения MCP. Параметр запроса `repo` выбирает участника уже открытого индекса.

Сборка по пути не переключает существующий корректный `active`. Для чтения нового набора проверь `active` либо явно задай `FILEGRAPH_SET` процессу чтения.

## Параллелизм

- `FILEGRAPH_JOBS=<число>` — общий запрошенный параллелизм. По умолчанию определяется через `os.availableParallelism()`; фактический бюджет общей службы может ограничить его дополнительно. Дробная величина округляется вниз, некорректная или меньше 1 даёт 1.
- `FILEGRAPH_GIT_JOBS=<число>` — параллелизм Git-команд; по умолчанию общий лимит. Также ограничивается бюджетом запуска, дробная величина округляется вниз, некорректная или меньше 1 даёт 1.
- `FILEGRAPH_TSC_JOBS=<число>` — параллелизм TS-задач; по умолчанию общий лимит и не выше него. Некорректная или меньше 1 даёт 1, дробная округляется вниз. Реальное число исполнителей зависит от доступной работы и планирования.

```sh
FILEGRAPH_JOBS=4 FILEGRAPH_GIT_JOBS=2 FILEGRAPH_TSC_JOBS=2 npm run filegraph -- --blame
```

## TypeScript и очередь задач

- `FILEGRAPH_TSC_CONFIG=<путь>` — явный `tsconfig.json` или `jsconfig.json`, используемый для выбора конфигурации исходников. Относительный путь считается от рабочего каталога запуска. Без переопределения конфигурация ищется по расположению файлов и принадлежности TS-проекту.
- `FILEGRAPH_TSC_SCHEDULE=roots|files|affinity` — режим планирования TS-задач; по умолчанию `roots`. `roots` закрепляет TS-проекты за исполнителями, `files` использует очередь файлов, `affinity` группирует работу по проектам с возможностью нескольких владельцев. Иное значение вызывает ошибку.
- `FILEGRAPH_TSC_FILES_PER_SESSION=<целое число>` — ориентир числа файлов на копию TS-контекста в режиме `affinity`; по умолчанию 1024. Требуется положительное целое число. Это не предел числа индексируемых файлов.
- `FILEGRAPH_TSC_PENDING_BYTES=<целое число>` — бюджет данных активных TS-задач в байтах; по умолчанию 16777216 (16 MiB). Требуется положительное безопасное целое число. Одна задача может превысить окно, когда других активных задач нет; это не лимит всей памяти Node.js или TS heap.
- `FILEGRAPH_TSC_EXECUTOR=threads|processes` — низкоуровневый выбор исполнителей; по умолчанию `threads`. Обычные `filegraph` и watch работают через общую службу, которая принимает только `threads`. `processes` относится к изолированным запускам через программный API; не предлагай его как рабочий переключатель обычной npm-команды.
- `FILEGRAPH_PERSISTENT_TS=1` — служебный режим сохранения TS-контекста между проходами. В изолированном watch значение `0` выбирает одноразовые дочерние процессы. Обычный watch использует общую службу, поэтому этот параметр не переводит его в изолированный режим.

```sh
FILEGRAPH_TSC_CONFIG=/absolute/path/to/project/tsconfig.json FILEGRAPH_JOBS=4 npm run filegraph -- /absolute/path/to/project
```

## Логи и профилирование

- `FILEGRAPH_LOG=json` — вывод событий логирования JSON-строками; по умолчанию человекочитаемый текст. Это не обещает JSON для всех профилей, ошибок и служебных сообщений.
- `FILEGRAPH_PROFILE=1` — включить диагностические профили этапов, времени, CPU и памяти; по умолчанию выключено. Отчёт описывает конкретный запуск; максимум RSS процесса может включать предыдущие проходы службы.

```sh
FILEGRAPH_PROFILE=1 FILEGRAPH_LOG=json FILEGRAPH_JOBS=4 npm run filegraph
```

## MCP и одноразовый CLI

```sh
# Stdio-сервер; обычно его запускает клиент агента
FILEGRAPH_SET=my-project npm run mcp

# Один запрос к той же базе
FILEGRAPH_SET=my-project npm run mcp:cli -- 'find({ queries: [{ name: "foo" }] })'

# Справка CLI
npm run mcp:cli -- --help
npm run mcp:cli -- -h

# Запрос из stdin: отдельный аргумент «-»
printf '%s\n' 'cycles({ queries: [{}] })' | npm run mcp:cli -- -
```

У MCP-сервера нет собственного HTTP-порта или флага выбора проекта: транспорт — stdio, база выбирается через окружение или каталог. Для клиента агента задай `FILEGRAPH_SET` в окружении его MCP-конфигурации и перезапусти подключение. Выполненный в отдельном терминале `export` не меняет окружение уже работающего клиента.

CLI принимает строку вызова, отдельный `-` для stdin, `--help` или `-h`. Без аргументов печатает справку и завершается с кодом 1; явная справка — с кодом 0. Это отдельный процесс, который не подключает инструменты к текущему агенту.

Параметры методов смотри в живой схеме MCP или справке CLI. Формат пакетных запросов, относительных путей и продолжений описан в [общих правилах карточек](../../graph-orchestrator/references/cards/common.md).

При ограничении IPC у `tsx` используй прямой запуск:

```sh
FILEGRAPH_SET=my-project node --import tsx src/mcp-graph/cli/index.ts 'find({ queries: [{ name: "foo" }] })'
```

## Веб-интерфейс

```sh
npm run ui

# Параметры Vite передаются внутреннему скрипту напрямую
npm --prefix web/ui run dev -- --host 127.0.0.1 --port 5173 --strictPort
npm --prefix web/ui run dev -- --help
```

`--host <адрес>` задаёт интерфейс, `--port <число>` — порт, `--strictPort` завершает запуск при занятом порте вместо выбора следующего. В конфигурации проекта `server.host: true`, поэтому стандартный запуск слушает все интерфейсы. Фактические адреса смотри в выводе Vite.

## Где проверять изменения параметров

Пути ниже относятся к репозиторию SymbolTrail:

- `package.json`, `setup/index.mjs` — команды npm и параметры установки.
- `src/cli/args.ts`, `src/cli/log.ts` — выбор корней, флаги и формат событий.
- `src/code-index/run/jobs/pool.ts`, `src/code-index/git/job-pool.ts` — общий и Git-параллелизм.
- `src/code-index/run/resolve/scheduling.ts`, `queue-roots.ts`, `worker-pool.ts`, `payload-window.ts` в том же каталоге — TS-параметры и их ограничения.
- `src/code-index/ts-runtime/project-configurations.ts` — выбор TS-конфигурации.
- `src/code-index/run/service/request-environment.ts`, `src/code-index/run/watch/indexer.ts` — ограничения общей службы и изолированного watch.
- `src/mcp-graph/load.ts`, `src/mcp-graph/cli/run.ts` — выбор базы чтения и аргументы CLI.
- `web/ui/vite.config.ts`, `web/ui/package.json` и справка установленного Vite — запуск UI.
