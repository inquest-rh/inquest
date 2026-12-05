import { ImageResponse } from "next/og";
import { markSvg } from "@/lib/mark";
import { HERO } from "@/lib/content";

// Built once at export time. Michroma ships only as woff2 here, which the renderer cannot read, so the wide
// caps are the bundled sans with wide tracking.
export const dynamic = "force-static";
export const alt = "Inquest: agents break your contract before launch";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// the hero's neural shell, flattened: a point lattice on a tilted torus, spike patches, and the one red finding
const R = 1.95, r = 1.02, LEAN = 0.5;
const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const PATCHES: [number, number, number, boolean][] = [[4.4, 1.45, 34, false], [0.05, 0.05, 40, false], [3.15, -0.1, 40, false], [5.0, 0.45, 30, false], [1.25, -0.6, 28, false], [1.75, -0.35, 46, true]];

function Shell() {
  const W = 560, H = 560, S = 66, cx = W / 2 - 10, cy = H / 2 - 15;
  const proj = (u: number, v: number, lift = 0) => {
    const k = R + (r + lift) * Math.cos(v);
    const x = k * Math.cos(u), y = (r + lift) * Math.sin(v), z = k * Math.sin(u);
    const y2 = y * Math.cos(LEAN) - z * Math.sin(LEAN), z2 = y * Math.sin(LEAN) + z * Math.cos(LEAN);
    const f = 7 / (7 - z2);
    // facing: outward normal against the view direction
    const nx = Math.cos(v) * Math.cos(u), ny = Math.sin(v), nz = Math.cos(v) * Math.sin(u);
    const nz2 = ny * Math.sin(LEAN) + nz * Math.cos(LEAN);
    return { x: cx + x * S * f, y: cy - y2 * S * f, z: z2, face: nz2 };
  };
  const dots: React.ReactNode[] = [];
  const U = 84, V = 28;
  for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
    const u = ((i + (j % 2) * 0.5) / U) * Math.PI * 2, v = (j / V) * Math.PI * 2;
    const p = proj(u, v);
    const a = p.face > 0 ? 0.35 + 0.6 * p.face : 0.1;
    dots.push(<circle key={`d${i}_${j}`} cx={p.x.toFixed(1)} cy={p.y.toFixed(1)} r={(p.face > 0 ? 1.25 + p.face * 0.6 : 0.9).toFixed(2)} fill="#dfe5ee" fillOpacity={a.toFixed(2)} />);
  }
  const rand = rng(7), g = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(2 * Math.PI * rand());
  const spikes: React.ReactNode[] = [];
  PATCHES.forEach(([pu, pv, n, red], k) => {
    for (let i = 0; i < n; i++) {
      const u = pu + g() * 0.12, v = pv + g() * 0.2, len = 0.18 + rand() * 0.55;
      const a = proj(u, v), b = proj(u, v, len);
      const c = red ? "#e5484d" : "#f4f6f9", op = a.face > -0.2 ? 0.75 : 0.25;
      spikes.push(<line key={`s${k}_${i}`} x1={a.x.toFixed(1)} y1={a.y.toFixed(1)} x2={b.x.toFixed(1)} y2={b.y.toFixed(1)} stroke={c} strokeOpacity={(op * 0.6).toFixed(2)} strokeWidth="0.8" />);
      spikes.push(<circle key={`t${k}_${i}`} cx={b.x.toFixed(1)} cy={b.y.toFixed(1)} r="1.4" fill={c} fillOpacity={op.toFixed(2)} />);
    }
  });
  return <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>{dots}{spikes}</svg>;
}

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "radial-gradient(90% 80% at 75% 45%, #15171c 0%, #07080a 70%)", color: "#f4f6f9", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "64px 0 56px 72px", width: 640 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 22, letterSpacing: 4 }}>
            <img width={30} height={30} src={`data:image/svg+xml;utf8,${encodeURIComponent(markSvg({ px: 30, cut: "#0b0c0f" }))}`} alt="" />
            INQUEST
          </div>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 58, lineHeight: 1.08, letterSpacing: 7, textTransform: "uppercase" }}>
            <span style={{ color: "rgba(244,246,249,0.72)" }}>{HERO.lines[0]}</span>
            <span>{HERO.lines[1]}</span>
            <span style={{ color: "rgba(244,246,249,0.72)" }}>{HERO.lines[2]}</span>
          </div>
          <div style={{ display: "flex", gap: 28, fontSize: 18, color: "#9a9ca3", borderTop: "1px solid rgba(255,255,255,0.15)", paddingTop: 20 }}>
            <span>Sealed in your tab</span><span>2 runs must agree</span><span>Paid in USDG</span>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1 }}><Shell /></div>
      </div>
    ),
    size
  );
}
