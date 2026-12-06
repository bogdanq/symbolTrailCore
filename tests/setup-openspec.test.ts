import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "setup/index.mjs");

const packageFiles = [
  "config.yaml",
  "schemas/graph-spec/schema.yaml",
  "schemas/graph-spec/templates/design.md",
  "schemas/graph-spec/templates/impact.md",
  "schemas/graph-spec/templates/proposal.md",
  "schemas/graph-spec/templates/spec.md",
  "schemas/graph-spec/templates/tasks.md",
];

function fixture() {
  return realpathSync(
    mkdtempSync(path.join(os.tmpdir(), "SymbolTrail OpenSpec project ")),
  );
}

function run(project: string, entry = cli, args = ["--openspec"]) {
  return spawnSync(
    process.execPath,
    [entry, "--project", project, "--agent", "codex", ...args],
    { cwd: os.tmpdir(), encoding: "utf8", timeout: 30_000 },
  );
}

function write(project: string, relative: string, content: string) {
  const file = path.join(project, relative);

  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function text(project: string, relative: string) {
  return readFileSync(path.join(project, relative), "utf8");
}

function assertAgentInstalled(project: string) {
  assert.match(text(project, ".codex/config.toml"), /SymbolTrail/);

  assert.ok(
    existsSync(path.join(project, ".codex/skills/graph-orchestrator/SKILL.md")),
  );
}

function assertManualTransfer(
  result: ReturnType<typeof run>,
  project: string,
  relative: string,
  sourceRoot = root,
) {
  assert.equal(
    result.status,
    0,
    result.stderr,
  );

  const output = `${result.stdout}\n${result.stderr}`;

  assert.match(output, /OpenSpec/i);
  assert.match(output, /вручную|руками/i);
  assert.match(output, /попрос[^.\n]*агент|поруч[^.\n]*агент/i);

  assert.ok(
    output.includes(`Источник: ${path.join(sourceRoot, "openspec")}`),
    output,
  );

  assert.ok(
    output.includes(`Назначение: ${path.join(project, "openspec")}`),
    output,
  );

  assert.ok(output.includes(path.join(project, relative)), output);
  assertAgentInstalled(project);
}

it("copies the OpenSpec package only with the flag and preserves it on repeat", () => {
  const project = fixture();

  try {
    const defaultSetup = run(
      project,
      cli,
      [],
    );

    assert.equal(
      defaultSetup.status,
      0,
      defaultSetup.stderr,
    );

    assertAgentInstalled(project);
    assert.ok(!existsSync(path.join(project, "openspec")));

    const first = run(project);

    assert.equal(
      first.status,
      0,
      first.stderr,
    );

    assertAgentInstalled(project);
    assert.doesNotMatch(`${first.stdout}\n${first.stderr}`, /вручную|руками/i);

    for (const file of packageFiles) {
      assert.equal(
        text(project, `openspec/${file}`),
        text(root, `openspec/${file}`),
      );
    }

    const before = packageFiles.map((file) => ({
      file,
      content: text(project, `openspec/${file}`),
      mtime: statSync(
        path.join(
          project,
          "openspec",
          file,
        ),
      ).mtimeMs,
    }));

    const repeated = run(project);

    assertManualTransfer(
      repeated,
      project,
      "openspec",
    );

    assert.deepEqual(
      packageFiles.map((file) => ({
        file,
        content: text(project, `openspec/${file}`),
        mtime: statSync(
          path.join(
            project,
            "openspec",
            file,
          ),
        ).mtimeMs,
      })),
      before,
    );

    assert.ok(!existsSync(path.join(project, ".SymbolTrail/setup-backups")));
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("explains the skipped OpenSpec transfer when setup targets its own distribution", () => {
  const clone = fixture();

  try {
    write(
      clone,
      "package.json",
      '{"type":"module"}\n',
    );

    for (const directory of ["setup", ".SymbolTrail/skills", "openspec"]) {
      cpSync(
        path.join(root, directory),
        path.join(clone, directory),
        { recursive: true },
      );
    }

    symlinkSync(
      path.join(root, "node_modules"),
      path.join(clone, "node_modules"),
      "dir",
    );

    const before = packageFiles.map((file) => ({
      file,
      content: text(clone, `openspec/${file}`),
      mtime: statSync(
        path.join(
          clone,
          "openspec",
          file,
        ),
      ).mtimeMs,
    }));

    const result = run(clone, path.join(clone, "setup/index.mjs"));

    assertManualTransfer(
      result,
      clone,
      "openspec",
      clone,
    );

    assert.deepEqual(
      packageFiles.map((file) => ({
        file,
        content: text(clone, `openspec/${file}`),
        mtime: statSync(
          path.join(
            clone,
            "openspec",
            file,
          ),
        ).mtimeMs,
      })),
      before,
    );

    assert.ok(!existsSync(path.join(clone, ".SymbolTrail/setup-backups")));
  }

  finally {
    rmSync(clone, { recursive: true, force: true });
  }
});

it("keeps a user's OpenSpec config and skips the whole package with manual migration advice", () => {
  const project = fixture();
  const original = "schema: custom-team-schema\ncontext: Мои настройки\n";

  try {
    write(
      project,
      "openspec/config.yaml",
      original,
    );

    const result = run(project);

    assertManualTransfer(
      result,
      project,
      "openspec/config.yaml",
    );

    assert.equal(text(project, "openspec/config.yaml"), original);
    assert.ok(!existsSync(path.join(project, "openspec/schemas/graph-spec")));
    assert.ok(!existsSync(path.join(project, ".SymbolTrail/setup-backups")));
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("preflights a conflicting template before installing the OpenSpec config or other templates", () => {
  const project = fixture();
  const template = "openspec/schemas/graph-spec/templates/spec.md";
  const original = "# Мой шаблон спецификации\n";

  try {
    write(
      project,
      template,
      original,
    );

    const result = run(project);

    assertManualTransfer(
      result,
      project,
      template,
    );

    assert.equal(text(project, template), original);
    assert.ok(!existsSync(path.join(project, "openspec/config.yaml")));

    assert.ok(
      !existsSync(
        path.join(project, "openspec/schemas/graph-spec/schema.yaml"),
      ),
    );

    assert.ok(
      !existsSync(
        path.join(project, "openspec/schemas/graph-spec/templates/proposal.md"),
      ),
    );
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("does not introduce config.yaml beside an existing OpenSpec config.yml", () => {
  const project = fixture();
  const original = "schema: existing-yml\n";

  try {
    write(
      project,
      "openspec/config.yml",
      original,
    );

    const result = run(project);

    assertManualTransfer(
      result,
      project,
      "openspec/config.yml",
    );

    assert.equal(text(project, "openspec/config.yml"), original);
    assert.ok(!existsSync(path.join(project, "openspec/config.yaml")));
    assert.ok(!existsSync(path.join(project, "openspec/schemas/graph-spec")));
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("adds the package alongside unrelated OpenSpec specs, changes and schemas", () => {
  const project = fixture();

  const existing = new Map([
    ["openspec/specs/search/spec.md", "# Требования проекта\n"],
    ["openspec/changes/team-change/proposal.md", "# Активное изменение\n"],
    ["openspec/schemas/team/schema.yaml", "name: team\n"],
  ]);

  try {
    for (const [file, content] of existing) {
      write(
        project,
        file,
        content,
      );
    }

    const result = run(project);

    assert.equal(
      result.status,
      0,
      result.stderr,
    );

    for (const file of packageFiles) {
      assert.equal(
        text(project, `openspec/${file}`),
        text(root, `openspec/${file}`),
      );
    }

    for (const [file, content] of existing) {
      assert.equal(text(project, file), content);
    }
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("treats a file occupying an OpenSpec parent directory as a package conflict", () => {
  const project = fixture();
  const original = "Здесь уже пользовательский файл\n";

  try {
    write(
      project,
      "openspec/schemas",
      original,
    );

    const result = run(project);

    assertManualTransfer(
      result,
      project,
      "openspec/schemas",
    );

    assert.equal(text(project, "openspec/schemas"), original);
    assert.ok(!existsSync(path.join(project, "openspec/config.yaml")));
  }

  finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it("does not follow an OpenSpec schema symlink outside the selected project", () => {
  const project = fixture();
  const outside = fixture();

  try {
    write(
      outside,
      "keep.md",
      "Внешние файлы не менять\n",
    );

    mkdirSync(path.join(project, "openspec/schemas"), { recursive: true });

    symlinkSync(
      outside,
      path.join(project, "openspec/schemas/graph-spec"),
      "dir",
    );

    const result = run(project);

    assertManualTransfer(
      result,
      project,
      "openspec/schemas/graph-spec",
    );

    assert.deepEqual(readdirSync(outside), ["keep.md"]);
    assert.equal(text(outside, "keep.md"), "Внешние файлы не менять\n");
    assert.ok(!existsSync(path.join(project, "openspec/config.yaml")));
  }

  finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

it("preserves occupied OpenSpec roots, including directory links with missing targets", () => {
  for (const kind of ["file", "directory-link", "dangling-link"]) {
    const project = fixture();
    const outside = fixture();
    const target = path.join(project, "openspec");

    const linked =
      kind === "dangling-link" ? path.join(outside, "missing") : outside;

    try {
      if (kind === "file") {
        write(
          project,
          "openspec",
          "Занятый путь OpenSpec\n",
        );
      }

      else {
        symlinkSync(
          linked,
          target,
          "dir",
        );
      }

      const result = run(project);

      assertManualTransfer(
        result,
        project,
        "openspec",
      );

      assert.deepEqual(readdirSync(outside), []);

      if (kind === "file") {
        assert.equal(text(project, "openspec"), "Занятый путь OpenSpec\n");
      }

      else {
        assert.ok(lstatSync(target).isSymbolicLink());
        assert.equal(readlinkSync(target), linked);
      }
    }

    finally {
      rmSync(project, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  }
});

it("does not distribute the tool's own active changes or main specs", () => {
  const clone = fixture();
  const project = fixture();

  try {
    write(
      clone,
      "package.json",
      '{"type":"module"}\n',
    );

    for (const directory of ["setup", ".SymbolTrail/skills", "openspec"]) {
      cpSync(
        path.join(root, directory),
        path.join(clone, directory),
        { recursive: true },
      );
    }

    symlinkSync(
      path.join(root, "node_modules"),
      path.join(clone, "node_modules"),
      "dir",
    );

    write(
      clone,
      "openspec/changes/tool-change/proposal.md",
      "Не является частью дистрибутива\n",
    );

    write(
      clone,
      "openspec/specs/tool/spec.md",
      "Требования самого инструмента\n",
    );

    const result = run(project, path.join(clone, "setup/index.mjs"));

    assert.equal(
      result.status,
      0,
      result.stderr,
    );

    for (const file of packageFiles) {
      assert.equal(
        text(project, `openspec/${file}`),
        text(clone, `openspec/${file}`),
      );
    }

    assert.ok(!existsSync(path.join(project, "openspec/changes")));
    assert.ok(!existsSync(path.join(project, "openspec/specs")));
  }

  finally {
    rmSync(clone, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  }
});
