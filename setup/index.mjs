import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const editors = ["cursor", "codex", "gigacode"];

function help(launcher) {
  const command = launcher ? "symboltrail setup" : "npm run setup --";
  const project = launcher ? "текущий каталог" : "репозиторий SymbolTrail";

  const catalogHelp = launcher
    ? '\nПри отсутствии index-roots.json setup записывает в него путь проекта и sourceRoot "src".\n' +
      "Запустите symboltrail index без пути, чтобы построить индекс по каталогу."
    : "";

  console.log(`Установка SymbolTrail в проект.

  ${command} [параметры]

  --project <путь>     Целевой проект; по умолчанию ${project}.
  --agent <список>     cursor,codex,gigacode, all или auto (по умолчанию).
                      auto выбирает существующие папки редакторов;
                      если их нет — настраивает все три редактора.
  --skills-dir <путь>  Папка скиллов относительно проекта.
                      По умолчанию .cursor/skills, .codex/skills или
                      .gigacode/skills — для выбранного редактора.
  --index <путь>      Построить индекс указанного проекта после установки.
  --openspec          Перенести конфигурацию, схемы и шаблоны OpenSpec.
  --help              Показать справку.

По умолчанию setup копирует скиллы и записывает MCP-конфигурацию.${catalogHelp}
Отличающиеся файлы OpenSpec нужно объединить вручную или с помощью агента.
Сервер запускает редактор.
Пример: ${command} --project ../my-app --agent cursor
После переноса установки SymbolTrail повторите настройку.`);
}

function optionsFrom(args, launcher) {
  const options = {
    root,
    project: launcher ? process.cwd() : root,
    launcher,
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

export async function runSetup(args = process.argv.slice(2), launcher = null) {
  if (args.includes("--help")) {
    help(launcher);

    return;
  }

  const options = optionsFrom(args, launcher);

  const { install } = await import("./install.mjs");

  await install(options);

  if (options.index) {
    const command = launcher
      ? [launcher, "index", options.index]
      : [
          "--import",
          pathToFileURL(path.join(root, "node_modules/tsx/dist/loader.mjs"))
            .href,
          path.join(root, "src/index.ts"),
          options.index,
        ];

    const result = spawnSync(
      process.execPath,
      command,
      { cwd: launcher ? process.cwd() : root, stdio: "inherit" },
    );

    if (result.error) throw result.error;

    if (result.status !== 0) throw new Error("Не удалось построить индекс.");
  }

  else {
    console.log(
      launcher
        ? "Построить индекс по каталогу: symboltrail index."
        : "Индекс создаётся отдельно: npm run filegraph -- <путь к проекту>.",
    );
  }

  console.log("Готово. Перезапустите редактор или сессию агента.");
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  runSetup().catch((error) => {
    console.error(
      `setup: ${error instanceof Error ? error.message : String(error)}`,
    );

    process.exitCode = 1;
  });
}
