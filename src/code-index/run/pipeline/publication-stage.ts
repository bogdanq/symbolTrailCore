/** Производные карты ждут разрешения на публикацию на диске, по одному корню в памяти. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serialize, deserialize } from "node:v8";
import { bindLibCards, libCards } from "../../fact-graph/libraries/cards.ts";
import type { LibCard } from "../../fact-graph/model/types.ts";
import type { PreparedRoot } from "./persist.ts";

type StoredRoot = { prepared: PreparedRoot; libs: LibCard[] };

export class PublicationStage {
  private directory?: string;
  private readonly files = new Set<string>();
  private sequence = 0;

  put(prepared: PreparedRoot): StagedRoot {
    this.directory ??= fs.mkdtempSync(
      path.join(os.tmpdir(), "symboltrail-publication-"),
    );

    const file = path.join(this.directory, String(this.sequence++));

    const stored: StoredRoot = {
      prepared,
      libs: libCards(prepared.built.factsMap),
    };

    fs.writeFileSync(file, serialize(stored));
    this.files.add(file);

    return new StagedRoot(this, file);
  }

  remove(file: string): void {
    if (!this.files.delete(file)) return;

    fs.rmSync(file, { force: true });

    if (this.files.size === 0) this.dispose();
  }

  dispose(): void {
    if (this.directory)
      fs.rmSync(this.directory, { recursive: true, force: true });

    this.directory = undefined;
    this.files.clear();
  }
}

export class StagedRoot {
  constructor(
    private readonly owner: PublicationStage,
    private readonly file: string,
  ) {}

  load(): PreparedRoot {
    const stored = deserialize(fs.readFileSync(this.file)) as StoredRoot;
    bindLibCards(stored.prepared.built.factsMap, stored.libs);

    return stored.prepared;
  }

  dispose(): void {
    this.owner.remove(this.file);
  }
}
