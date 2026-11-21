type DrawerHeader = { title: string; onClose: () => void };

export type DrawerFeedback = DrawerHeader &
  (
    | { status: "pending" | "empty" }
    | { status: "error"; error: unknown; onRetry: () => void }
  );
