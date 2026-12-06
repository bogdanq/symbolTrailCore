import { useEffect, useState } from "react";

const INPUT_DELAY_MS = 250;

export function useDebouncedInput(
  committed: string,
  onCommit: (value: string) => void,
) {
  const [previousCommitted, setPreviousCommitted] = useState(committed);
  const [value, setValue] = useState(committed);

  if (previousCommitted !== committed) {
    setPreviousCommitted(committed);
    setValue(committed);
  }

  useEffect(() => {
    if (value === committed) return;

    const timer = setTimeout(() => onCommit(value), INPUT_DELAY_MS);

    return () => clearTimeout(timer);
  }, [value, committed, onCommit]);

  return { value, onValueChange: setValue };
}
