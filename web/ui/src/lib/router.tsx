import { useRef } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { FilePage } from "@/pages/file";
import { RepoPage } from "@/pages/repo";
import { SearchPage } from "@/pages/search";
import { SymbolPage } from "@/pages/symbol";
import { WorldPage } from "@/pages/world";
import { WorldsPage } from "@/pages/worlds";
import { AppShell } from "@/shared/components/app-shell";
import { NotFound } from "@/shared/components/screen-state";
import { useFindShortcut } from "@/shared/hooks/use-find-shortcut";
import { worldFromQuery } from "@/shared/search/query";
import { worldNameFromPath } from "@/shared/utils/world-from-path";

function Shell() {
  const location = useLocation();
  const searchRef = useRef<HTMLInputElement>(null);

  useFindShortcut(searchRef);

  const find = location.pathname === "/find";
  const home = location.pathname === "/";
  const query = new URLSearchParams(location.search).get("q") ?? "";
  const fromQuery = find ? worldFromQuery(query) : "";
  const fromPath = worldNameFromPath(location.pathname);
  const worldName = fromQuery || fromPath;

  return (
    <AppShell find={find} home={home} worldName={worldName}>
      <Routes>
        <Route path="/" element={<WorldsPage />} />
        <Route path="/w/:world" element={<WorldPage />} />
        <Route path="/w/:world/r/:repo/f/*" element={<FilePage />} />
        <Route path="/w/:world/r/:repo/s" element={<SymbolPage />} />
        <Route path="/w/:world/r/:repo" element={<RepoPage />} />
        <Route path="/find" element={<SearchPage searchRef={searchRef} />} />
        <Route path="*" element={<NotFound className="p-3" />} />
      </Routes>
    </AppShell>
  );
}

export function Router() {
  return (
    <BrowserRouter
      future={{
        v7_startTransition: true,
        v7_relativeSplatPath: true,
      }}
    >
      <Shell />
    </BrowserRouter>
  );
}
