export type CardCase = {
  tool: string;
  query: Record<string, unknown>;
  content: RegExp;
};

export function cases(extension: string): CardCase[] {
  const file = `src/target.${extension}`;
  const selection = { repo: "alpha", file, symbol: "target" };

  return [
    {
      tool: "context",
      query: selection,
      content: /^incoming (?:7|21) files=\d+$/m,
    },
    {
      tool: "find",
      query: { repo: "alpha", file, name: "target" },
      content: /^points=1 files=1$/m,
    },
    {
      tool: "find",
      query: { name: "host", raw: true },
      content: /points=\d+/,
    },
    { tool: "dead", query: { src: "." }, content: /dead \.\s+\d+/ },
    { tool: "map", query: { prefix: "src" }, content: /hotspot/ },
    {
      tool: "context",
      query: { repo: "beta", file: `src/host.${extension}`, symbol: "host" },
      content: /^outgoing 3$/m,
    },
    {
      tool: "review",
      query: { repo: "alpha", files: [file] },
      content: /diff --git.*target/,
    },
  ];
}

export function scopedCases(extension: string): CardCase[] {
  const target = `src/target.${extension}`;

  return [
    {
      tool: "find",
      query: { name: "host", raw: true, repo: "alpha" },
      content: /host/,
    },
    {
      tool: "dead",
      query: { src: target, repo: "alpha" },
      content: /unused/,
    },
    {
      tool: "map",
      query: { prefix: "src", repo: "alpha" },
      content: /src/,
    },
  ];
}

export function emptyCases(extension: string): CardCase[] {
  return [
    {
      tool: "find",
      query: { name: "missing" },
      content: /^no-name$/,
    },
    {
      tool: "context",
      query: {
        repo: "alpha",
        file: `src/local.${extension}`,
        symbol: "missing",
      },
      content: new RegExp(
        `^no-symbol: "missing" · "src/local\\.${extension}"$`,
        "m",
      ),
    },
    {
      tool: "context",
      query: {
        repo: "alpha",
        file: `src/local.${extension}`,
        symbol: "local",
        direction: "outgoing",
      },
      content: /^outgoing 0$/m,
    },
    {
      tool: "dead",
      query: { repo: "alpha", src: `empty.${extension}` },
      content: /kinds file=1 export=0 import=0 decl=0/,
    },
    {
      tool: "map",
      query: { prefix: "absent" },
      content: /^map absent$/,
    },
    {
      tool: "review",
      query: { repo: "alpha", files: [`empty.${extension}`] },
      content: /no-diff$/,
    },
  ];
}
