// The Inquest mark: a sealed box seen from a corner. Each face is a maze (the search for a way in); the corner that
// faces you holds the keyhole (the one way in, shown in the signal red). Pure geometry, shared by the site, the
// favicon and the OG image.
type P = [number, number];
const A: P = [Math.cos(-Math.PI / 6), Math.sin(-Math.PI / 6)];
const B: P = [-A[0], A[1]];
const C: P = [0, 1];

// a labyrinth on one face, in unit coordinates: square rings around the face centre, each a single stroke broken by
// one door, plus a short wall from each door toward the next ring so the way in turns at every ring. Rotated per face.
function labyrinth(rings: number, turn: number): P[][] {
  const lines: P[][] = [], step = 0.5 / (rings + 0.8), door = step * 1.1;
  const rot = ([x, y]: P): P => { for (let i = 0; i < turn; i++) [x, y] = [1 - y, x]; return [x, y]; };
  for (let i = 1; i <= rings; i++) {
    const a = i * step, b = 1 - a, side = (i * 3 + turn) % 4;
    const c: P[] = [[a, a], [b, a], [b, b], [a, b]];
    const p = c[side], q = c[(side + 1) % 4];
    const lerp = (t: number): P => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const mid = i % 2 ? 0.68 : 0.32, half = door / (2 * (b - a));
    const d0 = lerp(mid - half), d1 = lerp(mid + half);
    // walk from one side of the door all the way round to the other
    lines.push([d1, q, c[(side + 2) % 4], c[(side + 3) % 4], p, d0]);
    if (i < rings) { const n = [[0, 1], [-1, 0], [0, -1], [1, 0]][side]; lines.push([d1, [d1[0] + n[0] * step, d1[1] + n[1] * step]]); }
  }
  return lines.map((l) => l.map(rot));
}

/** Paths for the mark in a 24×24 box. rings = labyrinth depth per face (detail by size). */
export function markPaths({ rings = 3, key = 1 }: { rings?: number; key?: number } = {}) {
  const O: P = [12, 12.6], R = 10.4;
  const faces: [P, P][] = [[A, B], [B, C], [A, C]];
  const pt = (f: number, u: number, v: number): P => { const [p, q] = faces[f]; return [O[0] + u * R * p[0] + v * R * q[0], O[1] + u * R * p[1] + v * R * q[1]]; };
  const f2 = (v: number) => +v.toFixed(2);
  let inner = "";
  faces.forEach((_, f) => {
    for (const line of labyrinth(rings, f + 1)) inner += line.map(([u, v], i) => { const [x, y] = pt(f, u, v); return `${i ? "L" : "M"}${f2(x)} ${f2(y)}`; }).join("");
  });
  // outline: the hexagon plus the three edges that meet at the near corner
  const top: P = [O[0], O[1] - R], ur: P = [O[0] + R * A[0], O[1] - R * 0.5], lr: P = [O[0] + R * A[0], O[1] + R * 0.5], bot: P = [O[0], O[1] + R], ll: P = [O[0] - R * A[0], O[1] + R * 0.5], ul: P = [O[0] - R * A[0], O[1] - R * 0.5];
  const hex = [top, ur, lr, bot, ll, ul].map((p: P, i: number) => `${i ? "L" : "M"}${f2(p[0])} ${f2(p[1])}`).join("") + "Z";
  const spokes = [ur, bot, ul].map((p: P) => `M${O[0]} ${O[1]}L${f2(p[0])} ${f2(p[1])}`).join("");
  // keyhole plate at the near corner: a small hexagon cut out of the maze
  const k = 2.7 * key;
  const plate = [0, 1, 2, 3, 4, 5].map((i: number) => { const t = -Math.PI / 2 + (i * Math.PI) / 3; return `${i ? "L" : "M"}${f2(O[0] + k * Math.cos(t))} ${f2(O[1] + k * Math.sin(t))}`; }).join("") + "Z";
  const kx = O[0], ky = O[1] - 0.55 * key, r = 1.05 * key;
  const keyhole = `M${kx} ${f2(ky - r)}a${f2(r)} ${f2(r)} 0 1 1 0 ${f2(2 * r)}a${f2(r)} ${f2(r)} 0 1 1 0 ${f2(-2 * r)}Z M${f2(kx - 0.42 * key)} ${f2(ky + 0.6 * key)}L${f2(kx + 0.42 * key)} ${f2(ky + 0.6 * key)}L${f2(kx + 0.75 * key)} ${f2(ky + 2.25 * key)}L${f2(kx - 0.75 * key)} ${f2(ky + 2.25 * key)}Z`;
  return { inner, frame: hex + spokes, plate, keyhole, center: O };
}

/** Detail for a size in CSS pixels: the labyrinth only where it can be read. */
export function markDetail(px: number) {
  if (px >= 48) return { rings: 3, wall: 0.5, edge: 1, key: 1 };
  if (px >= 20) return { rings: 1, wall: 1.1, edge: 1.5, key: 1.2 };
  return { rings: 0, wall: 1, edge: 1.6, key: 1.3 };
}

/** Standalone SVG string (favicon, panels, OG). `cut` paints the keyhole plate in that colour instead of masking. */
export function markSvg({ px = 64, ink = "#f4f6f9", signal = "#e5484d", bg = null, cut = null }: { px?: number; ink?: string; signal?: string; bg?: string | null; cut?: string | null } = {}) {
  const d = markDetail(px), m = markPaths(d), id = "mk" + d.rings;
  const lines = `<path d="${m.inner}" stroke-width="${d.wall}"/><path d="${m.frame}" stroke-width="${d.edge}"/>`;
  const plate = cut ? `<path d="${m.plate}" fill="${cut}" stroke="${ink}" stroke-width="${d.wall}"/>` : `<path d="${m.plate}" fill="none" stroke="${ink}" stroke-width="${d.wall}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${bg ? `<rect width="24" height="24" rx="5" fill="${bg}"/>` : ""}${cut ? "" : `<defs><mask id="${id}"><rect width="24" height="24" fill="#fff"/><path d="${m.plate}" fill="#000"/></mask></defs>`}<g ${cut ? "" : `mask="url(#${id})" `}fill="none" stroke="${ink}" stroke-linejoin="miter">${lines}</g>${plate}<path d="${m.keyhole}" fill="${signal}"/></svg>`;
}
