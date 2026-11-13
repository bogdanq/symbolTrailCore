import { useEffect, useState } from "react";

const PREFIX_DELAY_MS = 250;

export function usePrefixInput(
  prefix: string,
  onPrefix: (value: string) => void,
) {
  const [value, setValue] = useState(prefix);

  useEffect(() => {
    setValue(prefix);
  }, [prefix]);

  useEffect(() => {
    if (value === prefix) return;

    const timer = setTimeout(() => onPrefix(value), PREFIX_DELAY_MS);

    return () => clearTimeout(timer);
  }, [value, prefix, onPrefix]);

  return { value, onValueChange: setValue };
}
