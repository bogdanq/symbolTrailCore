export type CardCase = {
  tool: string;
  query: Record<string, unknown>;
  content: RegExp;
};

export function cases(extension: string): CardCase[] {
  const file = `src/target.${extension}`;
  const selection = { repo: "alpha", file, symbol: "target" };

  return [
    { tool: "callers", query: selection, content: /callers \d+/ },
    { tool: "dead", query: selection, content: /\s+live$/m },
    {
      tool: "find",
      query: { repo: "alpha", file, name: "target" },
      content: /callers \d+|points 1/,
    },
    {
      tool: "find",
      query: { name: "host", raw: true },
      content: /points \d+/,
    },
    { tool: "dead", query: {}, content: /dead\s+\d+/ },
    { tool: "shape", query: { name: "target" }, content: /target\(\)/ },
    { tool: "map", query: { prefix: "src" }, content: /hotspot/ },
    {
      tool: "callees",
      query: { repo: "beta", file: `src/host.${extension}`, symbol: "host" },
      content: /calls 3/,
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
      query: { file: target, repo: "alpha" },
      content: /unused/,
    },
    {
      tool: "shape",
      query: { name: "target", repo: "alpha" },
      content: /target/,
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
      tool: "callers",
      query: {
        repo: "alpha",
        file: `src/local.${extension}`,
        symbol: "missing",
      },
      content: /callers 0 · 0 files/,
    },
    {
      tool: "callees",
      query: {
        repo: "alpha",
        file: `src/local.${extension}`,
        symbol: "local",
      },
      content: /^calls 0$/m,
    },
    {
      tool: "dead",
      query: { repo: "alpha", file: `empty.${extension}` },
      content: /dead prod 0 · test 0/,
    },
    {
      tool: "map",
      query: { prefix: "absent" },
      content: /^map absent\n/,
    },
    {
      tool: "shape",
      query: { name: "missing" },
      content: /^missing  0 calls · 0 files/,
    },
    {
      tool: "review",
      query: { repo: "alpha", files: [`empty.${extension}`] },
      content: /no-diff$/,
    },
  ];
}
