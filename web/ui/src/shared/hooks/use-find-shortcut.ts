import { useEffect, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { findHref } from "@/shared/utils/find-href";

function isFindShortcut(event: KeyboardEvent): boolean {
  if (event.repeat || event.altKey || event.key.toLowerCase() !== "k") {
    return false;
  }

  return event.metaKey || event.ctrlKey;
}

export function useFindShortcut(searchRef: RefObject<HTMLInputElement | null>): void {
  const location = useLocation();
  const navigate = useNavigate();
  const find = location.pathname === "/find";

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!isFindShortcut(event)) {
        return;
      }

      event.preventDefault();

      if (location.pathname !== "/find") {
        navigate(findHref(location.pathname));
      }

      searchRef.current?.focus();
    }

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [location.pathname, navigate, searchRef]);

  useEffect(() => {
    if (!find) {
      return;
    }

    searchRef.current?.focus();
  }, [find, searchRef]);
}
