import { PageState } from "@/shared/components/page-state";

import { WorldLayout } from "./components/world-layout";
import { useWorldPage } from "./hooks/use-world-page";

type WorldPageProps = { className?: string };

export function WorldPage({ className }: WorldPageProps) {
  const page = useWorldPage();

  if (page.status !== "ready") {
    return <PageState className={className} issue={page} />;
  }

  return <WorldLayout className={className} body={page.body} />;
}
