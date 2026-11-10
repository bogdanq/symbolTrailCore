export type FixtureLine = {
  line: number;
  text: string;
};

export type FixtureFile = {
  path: string;
  symbols: readonly string[];
  lines: readonly FixtureLine[];
};

export type FixtureRepo = {
  name: string;
  snapshotAt: string | null;
  files: readonly FixtureFile[];
};

export type FixtureWorld = {
  name: string;
  dbPath: string;
  dbBytes: number;
  error: string | null;
  repos: readonly FixtureRepo[];
};

const plainFile: FixtureFile = {
  path: "src/a.js",
  symbols: ["a"],
  lines: [
    { line: 1, text: "export function a() {" },
    { line: 2, text: "  return 1;" },
    { line: 3, text: "}" },
  ],
};

export const fixture: readonly FixtureWorld[] = [
  {
    name: "app",
    dbPath: "worlds/app/index.sqlite",
    dbBytes: 1_280_000,
    error: null,
    repos: [
      {
        name: "web",
        snapshotAt: "2024-06-02",
        files: [
          {
            path: "src/app.js",
            symbols: [],
            lines: [
              { line: 1, text: 'import { home } from "./pages/home.js";' },
              { line: 2, text: "home();" },
            ],
          },
          {
            path: "src/pages/home.js",
            symbols: ["home", "foo"],
            lines: [
              { line: 1, text: 'import { foo } from "../../ui/src/index.js";' },
              { line: 2, text: "export function home() {" },
              { line: 3, text: "  foo();" },
              { line: 4, text: "  foo(a);" },
              { line: 5, text: "}" },
            ],
          },
          {
            path: "src/pages/home.test.js",
            symbols: [],
            lines: [
              { line: 1, text: 'import { home } from "./home.js";' },
              { line: 2, text: "home();" },
            ],
          },
          {
            path: "src/barrel.js",
            symbols: [],
            lines: [{ line: 1, text: 'export { foo } from "../../ui/src/index.js";' }],
          },
        ],
      },
      {
        name: "ui",
        snapshotAt: "2024-03-18",
        files: [
          {
            path: "src/index.js",
            symbols: ["foo", "bar"],
            lines: [
              { line: 1, text: "export function foo() {" },
              { line: 2, text: "  return 1;" },
              { line: 3, text: "}" },
              { line: 4, text: "export function bar() {" },
              { line: 5, text: "  return foo();" },
              { line: 6, text: "}" },
            ],
          },
          {
            path: "src/button.js",
            symbols: [],
            lines: [
              { line: 1, text: "export function button() {" },
              { line: 2, text: "  return null;" },
              { line: 3, text: "}" },
            ],
          },
        ],
      },
      {
        name: "api",
        snapshotAt: "2024-05-01",
        files: [
          {
            path: "src/server.js",
            symbols: [],
            lines: [
              { line: 1, text: 'import { qux } from "./routes.js";' },
              { line: 2, text: "qux();" },
            ],
          },
          {
            path: "src/routes.js",
            symbols: ["qux"],
            lines: [
              { line: 1, text: "export function qux() {" },
              { line: 2, text: "  return null;" },
              { line: 3, text: "}" },
            ],
          },
        ],
      },
    ],
  },
  {
    name: "plain",
    dbPath: "worlds/plain/index.sqlite",
    dbBytes: 40_960,
    error: null,
    repos: [
      {
        name: "lib",
        snapshotAt: "2024-02-11",
        files: [plainFile],
      },
    ],
  },
  {
    name: "quiet",
    dbPath: "worlds/quiet/index.sqlite",
    dbBytes: 81_920,
    error: null,
    repos: [
      {
        name: "lib",
        snapshotAt: "2024-07-09",
        files: [
          {
            path: "src/a.js",
            symbols: ["a"],
            lines: plainFile.lines,
          },
        ],
      },
    ],
  },
  {
    name: "blank",
    dbPath: "worlds/blank/index.sqlite",
    dbBytes: 4_096,
    error: null,
    repos: [],
  },
  {
    name: "broken",
    dbPath: "worlds/broken/index.sqlite",
    dbBytes: 20_480,
    error: "схема не совпала",
    repos: [],
  },
];

export function findWorld(name: string): FixtureWorld | undefined {
  for (const world of fixture) {
    if (world.name === name) {
      return world;
    }
  }

  return undefined;
}
