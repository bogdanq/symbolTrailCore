import { PageState } from "@/shared/components/page-state";

import { RepoLayout } from "./components/repo-layout";
import { useRepoPage } from "./hooks/use-repo-page";

type RepoPageProps = { className?: string };

export function RepoPage({ className }: RepoPageProps) {
  const page = useRepoPage();

  if (page.status !== "ready") {
    return <PageState className={className} issue={page} />;
  }

  return <RepoLayout className={className} body={page.body} />;
}
