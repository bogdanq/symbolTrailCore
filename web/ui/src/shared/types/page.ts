export type PageIssue =
  | { status: "empty" }
  | { status: "broken"; message: string }
  | { status: "missing" }
  | { status: "pending" }
  | { status: "error"; error: unknown; onRetry: () => void };

export type PageModel<Body> = PageIssue | { status: "ready"; body: Body };
