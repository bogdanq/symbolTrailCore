import type { SceneData } from "./types";
import {
  idSignature,
  edgeSignature,
  heatSignature,
  spanSignature,
} from "./signatures";

export class SceneChanges {
  private ids = "";
  private edges = "";
  private heat = "";
  private spans = "";

  update(data: SceneData) {
    const ids = idSignature(data);
    const edges = `${data.trace ?? ""}\0${edgeSignature(data.edges)}`;
    const heat = heatSignature(data.heat);
    const spans = spanSignature(data.heat);

    const result = {
      ids: ids !== this.ids,
      edges: edges !== this.edges,
      heat: heat !== this.heat,
      spans: data.layout === "heat" && spans !== this.spans,
    };

    this.ids = ids;
    this.edges = edges;
    this.heat = heat;
    this.spans = spans;

    return result;
  }
}
