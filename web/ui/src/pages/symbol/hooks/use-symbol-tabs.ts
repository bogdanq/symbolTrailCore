import { useCallback, useState } from "react";

import type { SymbolTab } from "../types/page";

export function useSymbolTabs() {
  const [tab, setTab] = useState<SymbolTab>("places");

  const onPlaces = useCallback((pressed: boolean) => {
    if (pressed) {
      setTab("places");
    }
  }, []);

  const onCommits = useCallback((pressed: boolean) => {
    if (pressed) {
      setTab("commits");
    }
  }, []);

  const onSimilar = useCallback((pressed: boolean) => {
    if (pressed) {
      setTab("similar");
    }
  }, []);

  return { tab, onPlaces, onCommits, onSimilar };
}
