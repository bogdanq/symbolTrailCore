export type MapArea = { area: string; repo?: string };

/** Объявление области с внешним fanIn. file — файл объявления, не `export { foo } from`. */
export type Door = DeclHit & { fanIn: number };

export type AreaSlice = {
  doors: Door[];
  neighbors: AreaRow[];
  inside: AreaRow[];
  hotspot: AreaRow[];
};

export type AreaRow = {
  repo?: string;
  symbol?: string;
  text: string;
  declaration?: Door;
};

export type DeclHit = {
  name: string;
  file: string;
  line: number;
  endLine?: number;
  repo?: string;
  symbol?: string;
  lineSelector?: boolean;
  exactSelector?: boolean;
};

export type AreaCount = { repo?: string; label: string; count: number };
