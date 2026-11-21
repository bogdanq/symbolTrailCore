import { useCallback } from "react";

export function useLineJump(
  line: number | undefined,
  onLine: ((line: number) => void) | undefined,
) {
  return useCallback(() => {
    if (line !== undefined) {
      onLine?.(line);
    }
  }, [line, onLine]);
}
