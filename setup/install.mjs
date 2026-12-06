import {
  constants,
  copyFileSync,
  cpSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { applyEdits, modify, parse as parseJson } from "jsonc-parser";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";

const skills = ["graph-orchestrator", "graph-bugfix", "symboltrail-help"];

const SERVER_NAME = "SymbolTrail";
const LEGACY_SERVER_NAME = "graph";

const configPaths = {
  cursor: ".cursor/mcp.json",
  codex: ".codex/config.toml",
  gigacode: ".gigacode/settings.json",
};

function record(value, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label}: ожидается объект.`);
  }

  return value;
}

function inside(project, target) {
  const relative = path.relative(project, target);

  return (
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function localPath(project, target) {
  let existing = target;

  while (!existsSync(existing)) {
    const parent = path.dirname(existing);

    if (parent === existing) throw new Error(`Не найден родитель: ${target}`);

    // lstat обнаруживает также символическую ссылку с отсутствующей целью.
    try {
      if (lstatSync(existing).isSymbolicLink()) {
        throw new Error(`Недоступная символическая ссылка: ${existing}`);
      }
    }

    catch (error) {
      if (error.code !== "ENOENT") throw error;
    }

    existing = parent;
  }

  if (!inside(project, target) || !inside(project, realpathSync(existing))) {
    throw new Error(`Путь выходит за пределы проекта: ${target}`);
  }
}

function configText(text, file, server, toml) {
  const errors = [];

  const parsed = toml
    ? parseToml(text, { integersAsBigInt: "asNeeded" })
    : parseJson(
        text || "{}",
        errors,
        { allowTrailingComma: true },
      );

  if (errors.length > 0) throw new Error(`Некорректный JSON: ${file}`);

  const config = record(parsed, file);
  const key = toml ? "mcp_servers" : "mcpServers";
  const servers = config[key] === undefined ? {} : record(config[key], key);
  const current = servers[SERVER_NAME];
  const legacy = servers[LEGACY_SERVER_NAME];

  const currentOptions =
    current === undefined ? {} : record(current, `${key}.${SERVER_NAME}`);

  const legacyOptions =
    legacy === undefined ? {} : record(legacy, `${key}.${LEGACY_SERVER_NAME}`);

  const nextServer = { ...legacyOptions, ...currentOptions, ...server };

  if (server.env) {
    nextServer.env = {
      ...legacyOptions.env,
      ...currentOptions.env,
      ...server.env,
    };
  }

  if (
    legacy === undefined &&
    current !== undefined &&
    isDeepStrictEqual({ ...currentOptions }, nextServer)
  )
    return text;

  if (toml) {
    const nextServers = { ...servers, [SERVER_NAME]: nextServer };
    delete nextServers[LEGACY_SERVER_NAME];

    return stringifyToml({ ...config, [key]: nextServers });
  }

  let updated = text || "{}";
  const editOptions = { formattingOptions: { insertSpaces: true, tabSize: 2 } };

  if (legacy !== undefined) {
    updated = applyEdits(
      updated,
      modify(
        updated,
        [key, LEGACY_SERVER_NAME],
        undefined,
        editOptions,
      ),
    );
  }

  const edits = modify(
    updated,
    [key, SERVER_NAME],
    nextServer,
    editOptions,
  );

  return `${applyEdits(updated, edits).trimEnd()}\n`;
}

function fingerprint(target) {
  if (!existsSync(target)) return null;

  const hash = createHash("sha256");

  function visit(file, relative) {
    const stat = lstatSync(file);

    if (stat.isSymbolicLink()) {
      throw new Error(`В папке скилла есть символическая ссылка: ${file}`);
    }

    hash.update(
      JSON.stringify([
        relative,
        stat.isDirectory(),
        stat.isDirectory() ? 0 : stat.size,
      ]),
    );

    if (stat.isDirectory()) {
      for (const name of readdirSync(file).sort()) {
        visit(path.join(file, name), path.join(relative, name));
      }
    }

    else {
      hash.update(readFileSync(file));
    }
  }

  visit(target, "");

  return hash.digest("hex");
}

function planOpenSpec(root, project) {
  const source = path.join(root, "openspec");
  const target = path.join(project, "openspec");
  const copies = [];
  const conflicts = new Set();

  function visit(relative) {
    const from = path.join(source, relative);
    const to = path.join(target, relative);
    const supplied = lstatSync(from);
    const existing = lstatSync(to, { throwIfNoEntry: false });

    if (
      supplied.isSymbolicLink() ||
      (!supplied.isDirectory() && !supplied.isFile())
    ) {
      throw new Error(`Недопустимый файл в поставке OpenSpec: ${from}`);
    }

    if (
      existing &&
      (existing.isSymbolicLink() ||
        (supplied.isDirectory() ? !existing.isDirectory() : !existing.isFile()))
    ) {
      conflicts.add(to);

      return;
    }

    if (supplied.isFile()) {
      if (!existing) copies.push({ source: from, target: to });

      else if (!readFileSync(from).equals(readFileSync(to))) conflicts.add(to);

      return;
    }

    if (relative === "") {
      const alternateConfig = path.join(target, "config.yml");

      if (lstatSync(alternateConfig, { throwIfNoEntry: false })) {
        conflicts.add(alternateConfig);
      }
    }

    const names =
      relative === "" ? ["config.yaml", "schemas"] : readdirSync(from);

    for (const name of names) visit(path.join(relative, name));
  }

  visit("");

  return { source, target, copies, conflicts };
}

function installOpenSpec(plan) {
  const { source, target, copies, conflicts } = plan;

  const transferHint =
    "Перенесите шаблоны и YAML вручную или попросите агента объединить " +
    "настройки OpenSpec.";

  if (conflicts.size > 0) {
    console.warn(
      `OpenSpec не перенесён: нужные пути уже заняты.\n` +
        [...conflicts].map((file) => `  ${file}`).join("\n") +
        `\nИсточник: ${source}\nНазначение: ${target}\n` +
        `${transferHint} Существующие файлы не изменены.`,
    );

    return;
  }

  for (const copy of copies) {
    mkdirSync(path.dirname(copy.target), { recursive: true });

    copyFileSync(
      copy.source,
      copy.target,
      constants.COPYFILE_EXCL,
    );
  }

  console.log(
    copies.length > 0
      ? `OpenSpec: шаблоны и YAML перенесены в ${target}`
      : `OpenSpec: перенос не выполнялся — шаблоны и YAML уже есть в ${target}.\n` +
          `Источник: ${source}\nНазначение: ${target}\n${transferHint}`,
  );
}

function ensureIndexCatalog(home, project) {
  const file = path.join(home, "index-roots.json");

  if (statSync(file, { throwIfNoEntry: false })?.isFile()) return file;

  // Имя должно совпадать с именем набора при запуске index с путём.
  const name =
    path.basename(project).replace(/[^A-Za-z0-9._-]/g, "-") || "root";

  const catalog = {
    active: name,
    db: [{ root: name, roots: [{ name, path: project, sourceRoot: "src" }] }],
  };

  mkdirSync(home, { recursive: true });

  const temporary = `${file}.${randomUUID()}.tmp`;

  try {
    writeFileSync(
      temporary,
      `${JSON.stringify(
        catalog,
        null,
        2,
      )}\n`,
      { mode: 0o600 },
    );

    linkSync(temporary, file);
  }

  catch (error) {
    if (error.code !== "EEXIST" || !statSync(file).isFile()) throw error;
  }

  finally {
    rmSync(temporary, { force: true });
  }

  return file;
}

export async function install(options) {
  const { root, project, agents, skillsDir, launcher } = options;
  const indexHome = launcher ? process.env.SYMBOLTRAIL_HOME : undefined;

  const skillsRoots = [
    ...new Set(
      agents.map((agent) =>
        path.resolve(project, skillsDir ?? `.${agent}/skills`),
      ),
    ),
  ];

  const backupRoot = path.join(
    project,
    ".SymbolTrail/setup-backups",
    randomUUID(),
  );

  const server = launcher
    ? {
        command: process.execPath,
        args: [launcher, "mcp"],
        env: { SYMBOLTRAIL_HOME: indexHome },
        cwd: project,
      }
    : {
        command: "node",
        args: [
          "--import",
          pathToFileURL(path.join(root, "node_modules/tsx/dist/loader.mjs"))
            .href,
          path.join(root, "src/mcp-graph/index.ts"),
        ],
        cwd: root,
      };

  localPath(project, backupRoot);

  const configs = agents.map((agent) => {
    const file = path.join(project, configPaths[agent]);

    localPath(project, file);
    const previous = existsSync(file) ? readFileSync(file, "utf8") : "";

    const next = configText(
      previous,
      file,
      server,
      agent === "codex",
    );

    return { file, previous, next };
  });

  const copies = skillsRoots.flatMap((skillsRoot) =>
    skills.map((name) => {
      const source = path.join(
        root,
        ".SymbolTrail",
        "skills",
        name,
      );

      const target = path.join(skillsRoot, name);

      localPath(project, target);

      if (!existsSync(path.join(source, "SKILL.md"))) {
        throw new Error(`В дистрибутиве отсутствует скилл ${name}.`);
      }

      return {
        source,
        target,
        changed: fingerprint(source) !== fingerprint(target),
      };
    }),
  );

  const openSpec = options.includeOpenSpec ? planOpenSpec(root, project) : null;

  if (indexHome) {
    const catalog = ensureIndexCatalog(indexHome, options.index ?? project);
    console.log(`Каталог индексов: ${catalog}`);
  }

  function backup(file) {
    const destination = path.join(backupRoot, path.relative(project, file));

    mkdirSync(path.dirname(destination), { recursive: true });

    cpSync(
      file,
      destination,
      { recursive: true, dereference: false },
    );

    console.log(`Резервная копия: ${destination}`);
  }

  for (const { source, target, changed } of copies) {
    if (!changed) continue;

    mkdirSync(path.dirname(target), { recursive: true });

    const temporary = path.join(
      path.dirname(target),
      `.SymbolTrail-${randomUUID()}`,
    );

    try {
      cpSync(
        source,
        temporary,
        { recursive: true },
      );

      if (existsSync(target)) backup(target);

      rmSync(target, { recursive: true, force: true });
      renameSync(temporary, target);
    }

    finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }

  for (const { file, previous, next } of configs) {
    if (previous === next) continue;

    mkdirSync(path.dirname(file), { recursive: true });

    if (existsSync(file)) backup(file);

    const temporary = `${file}.${randomUUID()}.tmp`;

    try {
      writeFileSync(
        temporary,
        next,
        { mode: 0o600 },
      );

      renameSync(temporary, file);
    }

    finally {
      rmSync(temporary, { force: true });
    }
  }

  if (openSpec) installOpenSpec(openSpec);

  console.log(`Проект: ${project}`);

  for (const skillsRoot of skillsRoots) {
    console.log(`Скиллы: ${skillsRoot}`);
  }

  console.log(`MCP настроен для: ${agents.join(", ")}`);
}
