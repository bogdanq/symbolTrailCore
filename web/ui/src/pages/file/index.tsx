import { PageState } from "@/shared/components/page-state";

import { FileLayout } from "./components/file-layout";
import { useFilePage } from "./hooks/use-file-page";

type FilePageProps = { className?: string };

export function FilePage({ className }: FilePageProps) {
  const page = useFilePage();

  if (page.status !== "ready") {
    return <PageState className={className} issue={page} />;
  }

  return <FileLayout className={className} body={page.body} />;
}
