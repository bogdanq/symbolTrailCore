export type CycleEdge = {
  from: string;
  to: string;
  kind: "import" | "reexport";
  line?: number;
};

export type FederatedCycleEdge = CycleEdge & {
  fromRepo?: string;
  toRepo?: string;
};

export type RepoCycleEdge = { from: string; to: string };
