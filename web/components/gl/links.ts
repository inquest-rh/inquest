// DOM the hero's 3D writes to every frame: the two cards, the data line between them, and the cables from the
// section labels to the shell. No React state.
export const heroLinks = {
  hero: null as HTMLElement | null,
  view: null as HTMLElement | null,
  cards: [null, null] as (HTMLElement | null)[],
  path: null as SVGPathElement | null,
  dot: null as SVGCircleElement | null,
  center: null as { x: number; y: number } | null,
  onFeed: null as null | (() => void),
  sealedAt: -1,
  /** section labels: each runs a trunk to a junction (a named part of the engine), which fans strands onto the rim */
  labels: [] as Label[],
  /** tags pinned to the shell with a leader line: the finding, the arbiter antenna, the verdict count */
  tags: [] as { kind: "finding" | "antenna" | "verdict"; el: HTMLElement | null; line: SVGPathElement | null }[]
};
export type Strand = { path: SVGPathElement | null; node: SVGCircleElement | null; knot: SVGCircleElement | null; bead: SVGCircleElement | null };
export type Label = {
  id: string; el: HTMLElement | null; side: -1 | 1; start: SVGCircleElement | null;
  trunk: SVGPathElement | null; junction: SVGCircleElement | null; halo: SVGCircleElement | null; jtag: HTMLElement | null;
  beads: (SVGCircleElement | null)[]; strands: Strand[];
};
export const STRANDS = 6;
