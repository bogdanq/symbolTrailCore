import { useCallback, type KeyboardEvent, type MouseEvent } from "react";

function isControlTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("a, button") !== null;
}

export function useRowActivation(id: string, onActivate: (id: string) => void) {
  const onClick = useCallback(
    (event: MouseEvent<HTMLTableRowElement>) => {
      if (isControlTarget(event.target)) {
        return;
      }

      onActivate(id);
    },
    [id, onActivate],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTableRowElement>) => {
      if (event.key !== "Enter" || isControlTarget(event.target)) {
        return;
      }

      onActivate(id);
    },
    [id, onActivate],
  );

  return { onClick, onKeyDown };
}
