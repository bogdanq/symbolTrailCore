/** Удаление исчезнувших файлов и их недостижимой истории. */
import type { IndexDb } from "../open";
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";
import { deleteMissingFiles } from "./files";

export function deleteMissingHistory(
  db: IndexDb,
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
): string[] {
  const prevIds = (
    db.prepare("SELECT id FROM file WHERE repo = ?").all(repoName) as {
      id: string;
    }[]
  ).map((r) => r.id);

  const gone = deleteMissingFiles(
    writers,
    repoName,
    maps,
    prevIds,
  );

  if (gone.length > 0) {
    for (const id of gone) writers.deleteShaPointsFile.run(repoName, id);

    writers.gcCommits.run(
      repoName,
      repoName,
      repoName,
    );

    writers.gcIssues.run(repoName, repoName);
  }

  return gone;
}
