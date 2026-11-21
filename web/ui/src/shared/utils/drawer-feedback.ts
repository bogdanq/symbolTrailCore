import type { DrawerFeedback } from "@/shared/types/drawer";

export function drawerFeedback(
  title: string | null,
  query: { status: "pending" | "error" | "success"; error: unknown },
  onClose: () => void,
  onRetry: () => void,
  found = true,
): DrawerFeedback | null {
  if (title === null) return null;

  if (query.status === "success") {
    return found ? null : { status: "empty", title, onClose };
  }

  if (query.status === "error") {
    return { status: "error", title, error: query.error, onRetry, onClose };
  }

  return { status: "pending", title, onClose };
}
