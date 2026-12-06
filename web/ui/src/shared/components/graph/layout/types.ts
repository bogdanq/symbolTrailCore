export type Rgb = [number, number, number];

export type LayoutPoint = {
  id: string;
  x: number;
  y: number;
  span: number;
  depth?: number;
};

export type LayoutFrame = {
  kind: "repo" | "file" | "folder";
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type LaidOut = {
  points: LayoutPoint[];
  frames: LayoutFrame[];
};
