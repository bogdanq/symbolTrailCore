import { PageState } from "@/shared/components/page-state";

import { SymbolLayout } from "./components/symbol-layout";
import { useSymbolPage } from "./hooks/use-symbol-page";

type SymbolPageProps = { className?: string };

export function SymbolPage({ className }: SymbolPageProps) {
  const page = useSymbolPage();

  if (page.status !== "ready") {
    return <PageState className={className} issue={page} />;
  }

  return <SymbolLayout className={className} body={page.body} />;
}
