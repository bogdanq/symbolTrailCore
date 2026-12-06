import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const editors = ["cursor", "codex", "gigacode"];

function help() {
  console.log(`Установка SymbolTrail в проект (глобальные настройки не меняются).

  npm run setup -- [параметры]

  --project <путь>     Целевой проект; по умолчанию репозиторий SymbolTrail.
  --agent <список>     cursor,codex,gigacode, all или auto (по умолчанию).
                      auto выбирает существующие папки редакторов;
                      если их нет — настраивает все три редактора.
  --skills-dir <путь>  Папка скиллов относительно проекта.
                      По умолчанию .cursor/skills, .codex/skills или
                      .gigacode/skills — для выбранного редактора.
  --index <путь>      Построить индекс указанного проекта после установки.
  --openspec          Перенести конфигурацию, схемы и шаблоны OpenSpec.
  --help              Показать справку.

По умолчанию setup копирует скиллы и записывает MCP-конфигурацию.
Отличающиеся файлы OpenSpec нужно объединить вручную или с помощью агента.
Сервер запускает редактор.
Зависимости индексатора нужно установить отдельно до запуска setup.
Пример: npm run setup -- --project ../my-app --agent cursor
Исходники SymbolTrail остаются в клонированном репозитории.
После переноса или удаления этого репозитория повторите настройку.`);
}

function optionsFrom(args) {
  const options = {
    root,
    project: root,
    agents: "auto",
    skillsDir: null,
    index: null,
    includeOpenSpec: false,
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === "--openspec") {
      options.includeOpenSpec = true;

      continue;
    }

    if (["--project", "--agent", "--skills-dir", "--index"].includes(arg)) {
      const value = args[index + 1];

      if (!value || value.startsWith("--")) {
        throw new Error(`Для ${arg} нужно значение.`);
      }

      index += 1;

      if (arg === "--project") options.project = path.resolve(value);

      if (arg === "--agent") options.agents = value;

      if (arg === "--skills-dir") options.skillsDir = value;

      if (arg === "--index") options.index = path.resolve(value);
    }

    else {
      throw new Error(`Неизвестный параметр: ${arg}. См. --help.`);
    }
  }

  if (!statSync(options.project).isDirectory()) {
    throw new Error(`Нет каталога проекта: ${options.project}`);
  }

  options.project = realpathSync(options.project);
  const selected = options.agents.split(",");

  if (options.agents === "auto") {
    options.agents = editors.filter((name) =>
      existsSync(path.join(options.project, `.${name}`)),
    );

    if (options.agents.length === 0) options.agents = [...editors];
  }

  else if (options.agents === "all") {
    options.agents = [...editors];
  }

  else {
    if (selected.some((name) => !editors.includes(name))) {
      throw new Error(
        "--agent: допустимы cursor,codex,gigacode, all или auto.",
      );
    }

    options.agents = [...new Set(selected)];
  }

  if (options.skillsDir !== null) {
    const skillsPath = path.resolve(options.project, options.skillsDir);
    const relative = path.relative(options.project, skillsPath);

    if (
      path.isAbsolute(options.skillsDir) ||
      relative === "" ||
      relative === ".." ||
      relative.startsWith(`..${path.sep}`)
    ) {
      throw new Error("--skills-dir должен указывать на папку внутри проекта.");
    }
  }

  if (options.index && !statSync(options.index).isDirectory()) {
    throw new Error(`Нет каталога для индексации: ${options.index}`);
  }

  return options;
}

async function main() {
  if (process.argv.slice(2).includes("--help")) {
    help();

    return;
  }

  const options = optionsFrom(process.argv.slice(2));

  const { install } = await import("./install.mjs");

  await install(options);

  if (options.index) {
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        pathToFileURL(path.join(root, "node_modules/tsx/dist/loader.mjs")).href,
        path.join(root, "src/index.ts"),
        options.index,
      ],
      { cwd: root, stdio: "inherit" },
    );

    if (result.error) throw result.error;

    if (result.status !== 0) throw new Error("Не удалось построить индекс.");
  }

  else {
    console.log(
      "Индекс создаётся отдельно: npm run filegraph -- <путь к проекту>.",
    );
  }

  console.log("Готово. Перезапустите редактор или сессию агента.");
}

main().catch((error) => {
  console.error(
    `setup: ${error instanceof Error ? error.message : String(error)}`,
  );

  process.exitCode = 1;
});
