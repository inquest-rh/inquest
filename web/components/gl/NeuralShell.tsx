"use client";
// The neural shell: a torus drawn as a lattice of points whose surface breathes in slow travelling waves, with dense
// patches of fine spikes growing out along the surface normal and pulses running out along them. Section labels
// send cables into it: each cable runs to a junction (a named part of the engine) and fans from there onto the rim.
// One patch is red: the finding. Sealing (hold, or leaving the hub) calms the waves, pulls every spike in, turns
// the finding white, and runs one ring around the shell.
// Four draw calls: points, spike lines, spike tips, pulses. Everything moves in the vertex shaders; the cable
// anchors use the same wave function on the CPU so they sit on the moving surface.
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { motion, damp, clamp01 } from "@/lib/motion";
import { heroLinks } from "./links";

const R = 1.95, r = 1.02;
const TURN = 110, TILT = 5, LEAN = 0.5;
const ASSEMBLE_S = 0.9, HOLD_SEALED_MS = 2600, SWEEP_S = 1.1;
const DEG = Math.PI / 180;
const expoOut = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());

// the surface wave: the same sum of sines in GLSL and in JS
const WAVE_GLSL = /* glsl */ `
  float wave(vec2 uv, float t) {
    return 0.045 * sin(2.0 * uv.x + 3.0 * uv.y + t * 0.55)
         + 0.028 * sin(5.0 * uv.x - 2.0 * uv.y - t * 0.8)
         + 0.018 * sin(3.0 * uv.x + 7.0 * uv.y + t * 1.1)
         + 0.012 * sin(9.0 * uv.x + 1.0 * uv.y - t * 0.6);
  }`;
const wave = (u: number, v: number, t: number) =>
  0.045 * Math.sin(2 * u + 3 * v + t * 0.55) + 0.028 * Math.sin(5 * u - 2 * v - t * 0.8) + 0.018 * Math.sin(3 * u + 7 * v + t * 1.1) + 0.012 * Math.sin(9 * u + v - t * 0.6);
const surf = (u: number, v: number, out = new THREE.Vector3()) => out.set((R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R + r * Math.cos(v)) * Math.sin(u));
const norm = (u: number, v: number, out = new THREE.Vector3()) => out.set(Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u));
const onShell = (u: number, v: number, t: number, amp: number, out = new THREE.Vector3()) => { surf(u, v, out); return out.addScaledVector(norm(u, v, tmpN2), wave(u, v, t) * amp); };

// the finding (red patch) and the arbiter antenna
const HOT: [number, number] = [2.35, 0.15];
const ANTENNA: [number, number] = [4.4, 1.45];

type Patch = { u: number; v: number; n: number; len: [number, number]; up: number; su: number; sv: number; red?: boolean };
// patches the way the reference has them: tall antennae on top, wide fans on the outer rim, fans into the hole
const PATCHES: Patch[] = [
  { u: ANTENNA[0], v: ANTENNA[1], n: 70, len: [0.45, 1.1], up: 1.1, su: 0.07, sv: 0.06 },
  { u: 0.9, v: 1.4, n: 46, len: [0.35, 0.85], up: 0.9, su: 0.06, sv: 0.06 },
  { u: 0.05, v: 0.05, n: 150, len: [0.18, 0.62], up: 0.05, su: 0.16, sv: 0.3 },
  { u: 3.15, v: -0.1, n: 140, len: [0.18, 0.6], up: 0.0, su: 0.15, sv: 0.28 },
  { u: 1.25, v: -0.6, n: 110, len: [0.15, 0.5], up: -0.1, su: 0.14, sv: 0.22 },
  { u: 5.0, v: 0.45, n: 110, len: [0.15, 0.52], up: 0.15, su: 0.14, sv: 0.24 },
  { u: 3.95, v: -0.75, n: 90, len: [0.15, 0.48], up: -0.15, su: 0.12, sv: 0.2 },
  { u: 5.8, v: 2.6, n: 110, len: [0.16, 0.45], up: 0.1, su: 0.2, sv: 0.22 },
  { u: 2.2, v: 2.75, n: 90, len: [0.16, 0.42], up: 0.1, su: 0.18, sv: 0.2 },
  { u: HOT[0], v: HOT[1], n: 130, len: [0.2, 0.7], up: 0.1, su: 0.13, sv: 0.22, red: true }
];
const angDist = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

const COMMON = /* glsl */ `
  uniform float uTime, uSeal, uSweep, uPx, uWave, uGrow;
  ${WAVE_GLSL}
  vec3 shell(vec3 p, vec3 n, vec2 uv) { return p + n * wave(uv, uTime) * uWave; }
  float facing(vec3 n, vec3 wp) { return dot(normalize(mat3(modelMatrix) * n), normalize(cameraPosition - wp)); }
`;

const POINT_VERT = /* glsl */ `
  attribute vec3 aN; attribute vec2 aUV; attribute float aSeed; attribute float aHot; attribute float aZone;
  ${COMMON}
  varying vec3 vCol; varying float vA;
  void main() {
    vec4 w = modelMatrix * vec4(shell(position, aN, aUV), 1.0);
    vec4 mv = viewMatrix * w;
    gl_Position = projectionMatrix * mv;
    float f = facing(aN, w.xyz);
    float front = smoothstep(-0.3, 0.45, f);
    float lit = 0.7 + 0.3 * normalize(mat3(modelMatrix) * aN).y;
    float tw = 0.84 + 0.16 * sin(uTime * 1.3 + aSeed * 40.0);
    // the wave crest reads as a little brighter, like light moving over the surface
    float crest = 0.5 + 0.5 * smoothstep(-0.04, 0.06, wave(aUV, uTime)) * uWave;
    float dd = abs(fract(aUV.x / 6.2831853) - uSweep);
    float ring = uSweep > 0.0 && uSweep < 1.0 ? smoothstep(0.035, 0.0, min(dd, 1.0 - dd)) : 0.0;
    vec3 base = mix(vec3(0.86, 0.9, 0.96), vec3(0.46, 0.54, 0.66), 0.5 - 0.5 * cos(aUV.y));
    base = mix(base, vec3(1.0), aZone * 0.55 * (1.0 - uSeal));        // patches glow where spikes grow
    vCol = mix(base, vec3(0.92, 0.29, 0.31), aHot * (1.0 - uSeal) * 0.9) * lit * tw * (0.75 + 0.35 * crest);
    vA = mix(0.12, 1.0, front) * (0.8 + 0.25 * uSeal) + ring * 0.8;
    gl_PointSize = (1.35 + 1.45 * front + aZone * 0.8 * (1.0 - uSeal) + ring * 1.2) * uPx / -mv.z;
  }`;
const POINT_FRAG = /* glsl */ `
  varying vec3 vCol; varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = (smoothstep(0.5, 0.26, d) + exp(-d * d * 14.0) * 0.5) * vA;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vCol, a);
  }`;

// spike vertices: aT 0 at the root, 1 at the tip; PULSE draws one light per spike travelling outwards
const SPIKE_VERT = /* glsl */ `
  attribute vec3 aN; attribute vec2 aUV; attribute vec3 aDir; attribute float aLen; attribute float aT; attribute float aSeed; attribute float aRed;
  ${COMMON}
  varying vec3 vCol; varying float vA;
  void main() {
    vec3 root = shell(position, aN, aUV);
    vec3 sway = 0.1 * vec3(sin(uTime * 0.7 + aSeed * 9.0), 0.4 * sin(uTime * 0.5 + aSeed * 5.0), cos(uTime * 0.6 + aSeed * 7.0));
    vec3 d = normalize(aDir + sway);
    float len = aLen * uGrow * (0.82 + 0.18 * sin(uTime * 0.9 + aSeed * 13.0));
    float t = aT;
    #ifdef PULSE
      t = fract(uTime * (0.22 + aSeed * 0.25) + aSeed * 7.0);
    #endif
    vec4 w = modelMatrix * vec4(root + d * len * t, 1.0);
    vec4 mv = viewMatrix * w;
    gl_Position = projectionMatrix * mv;
    float front = smoothstep(-0.45, 0.4, facing(aDir, w.xyz));
    vCol = mix(vec3(0.93, 0.95, 0.99), vec3(0.92, 0.29, 0.31), aRed * (1.0 - uSeal));
    float grown = smoothstep(0.02, 0.2, uGrow);
    #if defined(TIP)
      vA = mix(0.25, 1.0, front) * grown;
      gl_PointSize = (1.5 + 1.3 * front) * uPx / -mv.z;
    #elif defined(PULSE)
      vA = sin(3.14159 * t) * mix(0.2, 1.0, front) * grown;
      gl_PointSize = (2.2 + 1.6 * front) * uPx / -mv.z;
    #else
      vA = mix(0.03, 0.6, aT) * mix(0.3, 1.0, front) * smoothstep(0.0, 0.12, uGrow);
    #endif
  }`;
const SPIKE_FRAG = /* glsl */ `
  varying vec3 vCol; varying float vA;
  void main() {
    #if defined(TIP) || defined(PULSE)
      float d = length(gl_PointCoord - 0.5);
      float a = (smoothstep(0.5, 0.22, d) + exp(-d * d * 12.0) * 0.5) * vA;
      if (a < 0.004) discard;
      gl_FragColor = vec4(vCol, a);
    #else
      gl_FragColor = vec4(vCol, vA);
    #endif
  }`;

function buildPoints(U: number, V: number) {
  const n = U * V, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), seed = new Float32Array(n), hot = new Float32Array(n), zone = new Float32Array(n);
  const r0 = rng(11), p = new THREE.Vector3(), q = new THREE.Vector3();
  let k = 0;
  for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
    const u = ((i + (j % 2) * 0.5) / U) * Math.PI * 2, v = (j / V) * Math.PI * 2;
    surf(u, v, p); norm(u, v, q);
    pos.set([p.x, p.y, p.z], k * 3); nor.set([q.x, q.y, q.z], k * 3); uv.set([u, v], k * 2); seed[k] = r0();
    let z = 0;
    for (const P of PATCHES) {
      const du = angDist(u, P.u), dv = angDist(v, P.v);
      const g = Math.exp(-(du * du) / (2 * (P.su * 1.4) ** 2) - (dv * dv) / (2 * (P.sv * 1.4) ** 2));
      if (P.red) hot[k] = Math.max(hot[k], g); else z = Math.max(z, g);
    }
    zone[k] = z;
    k++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aN", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("aUV", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  g.setAttribute("aHot", new THREE.BufferAttribute(hot, 1));
  g.setAttribute("aZone", new THREE.BufferAttribute(zone, 1));
  return g;
}

function buildSpikes(scale: number) {
  const r0 = rng(29);
  const hairs: { u: number; v: number; root: THREE.Vector3; n: THREE.Vector3; dir: THREE.Vector3; len: number; seed: number; red: number }[] = [];
  for (const P of PATCHES) {
    const count = Math.round(P.n * scale);
    for (let i = 0; i < count; i++) {
      const u = P.u + gauss(r0) * P.su, v = P.v + gauss(r0) * P.sv;
      const root = surf(u, v), n = norm(u, v);
      const dir = n.clone().add(new THREE.Vector3(gauss(r0), gauss(r0), gauss(r0)).multiplyScalar(0.15)).add(new THREE.Vector3(0, P.up, 0)).normalize();
      // spikes are longest at the middle of a patch, shorter at its edge
      const centre = Math.exp(-(angDist(u, P.u) ** 2) / (2 * P.su ** 2) - (angDist(v, P.v) ** 2) / (2 * P.sv ** 2));
      hairs.push({ u, v, root, n, dir, len: (P.len[0] + (P.len[1] - P.len[0]) * Math.pow(r0(), 0.9)) * (0.55 + 0.45 * centre), seed: r0(), red: P.red ? 1 : 0 });
    }
  }
  const make = (perHair: number) => {
    const N = hairs.length * perHair;
    const a = { position: new Float32Array(N * 3), aN: new Float32Array(N * 3), aUV: new Float32Array(N * 2), aDir: new Float32Array(N * 3), aLen: new Float32Array(N), aT: new Float32Array(N), aSeed: new Float32Array(N), aRed: new Float32Array(N) };
    hairs.forEach((h, i) => {
      for (let e = 0; e < perHair; e++) {
        const k = i * perHair + e;
        a.position.set([h.root.x, h.root.y, h.root.z], k * 3); a.aN.set([h.n.x, h.n.y, h.n.z], k * 3); a.aUV.set([h.u, h.v], k * 2);
        a.aDir.set([h.dir.x, h.dir.y, h.dir.z], k * 3); a.aLen[k] = h.len; a.aT[k] = perHair === 1 ? 1 : e; a.aSeed[k] = h.seed; a.aRed[k] = h.red;
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(a.position, 3));
    g.setAttribute("aN", new THREE.BufferAttribute(a.aN, 3));
    g.setAttribute("aUV", new THREE.BufferAttribute(a.aUV, 2));
    g.setAttribute("aDir", new THREE.BufferAttribute(a.aDir, 3));
    g.setAttribute("aLen", new THREE.BufferAttribute(a.aLen, 1));
    g.setAttribute("aT", new THREE.BufferAttribute(a.aT, 1));
    g.setAttribute("aSeed", new THREE.BufferAttribute(a.aSeed, 1));
    g.setAttribute("aRed", new THREE.BufferAttribute(a.aRed, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5);
    return g;
  };
  return { lines: make(2), tips: make(1) };
}

const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmpN = new THREE.Vector3(), tmpN2 = new THREE.Vector3(), camPos = new THREE.Vector3();
const bez = (t: number, a: number, b: number, c: number, d: number) => { const m = 1 - t; return m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d; };
const P = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const op = (el: Element | null | undefined, v: number) => { if (el) (el as SVGElement).style.opacity = v.toFixed(3); };
const at = (el: Element | null | undefined, x: number, y: number) => { if (el) { el.setAttribute("cx", x.toFixed(1)); el.setAttribute("cy", y.toFixed(1)); } };

export function NeuralShell({ small = false }: { small?: boolean }) {
  const outer = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const { camera, size } = useThree();
  const uni = useMemo(() => ({ uTime: { value: 0 }, uSeal: { value: 0 }, uSweep: { value: 0 }, uPx: { value: 800 }, uGrow: { value: 1 }, uWave: { value: 1 } }), []);
  const pts = useMemo(() => buildPoints(small ? 120 : 200, small ? 40 : 62), [small]);
  const spikes = useMemo(() => buildSpikes(small ? 0.45 : 1), [small]);
  const mats = useMemo(() => {
    const base = { uniforms: uni, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending };
    return {
      points: new THREE.ShaderMaterial({ ...base, vertexShader: POINT_VERT, fragmentShader: POINT_FRAG }),
      lines: new THREE.ShaderMaterial({ ...base, vertexShader: SPIKE_VERT, fragmentShader: SPIKE_FRAG }),
      tips: new THREE.ShaderMaterial({ ...base, vertexShader: SPIKE_VERT, fragmentShader: SPIKE_FRAG, defines: { TIP: "" } }),
      pulse: new THREE.ShaderMaterial({ ...base, vertexShader: SPIKE_VERT, fragmentShader: SPIKE_FRAG, defines: { PULSE: "" } })
    };
  }, [uni]);
  useEffect(() => () => { pts.dispose(); spikes.lines.dispose(); spikes.tips.dispose(); Object.values(mats).forEach((m) => m.dispose()); }, [pts, spikes, mats]);

  const st = useRef({ tx: 0, ty: 0, rot: 0.6, timed: 0, whole: false, sweep0: -10, wanted: false, t: 0 });

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 1 / 30);
    const S = st.current, og = outer.current, sg = spin.current;
    if (!og || !sg) return;
    const still = motion.reduced;
    if (!still) S.t += dt;
    uni.uTime.value = S.t;
    const vr = heroLinks.view?.getBoundingClientRect();
    const vh = vr?.height || size.height;
    uni.uPx.value = state.viewport.dpr * (vh / 800) * 11;

    const want = motion.hold || (heroLinks.sealedAt > 0 && performance.now() - heroLinks.sealedAt < HOLD_SEALED_MS);
    if (want && !S.wanted) heroLinks.onFeed?.();
    S.wanted = want;
    S.timed = clamp01(S.timed + (want ? 1 : -1) * (Math.min(dtRaw, 0.25) / ASSEMBLE_S));
    const A = still ? 0 : Math.max(expoOut(S.timed), clamp01(motion.heroExit * 1.6));
    if (A >= 0.995 && !S.whole) { S.whole = true; S.sweep0 = state.clock.elapsedTime; }
    if (A < 0.9) S.whole = false;
    uni.uSeal.value = A;
    uni.uGrow.value = 1 - A;
    uni.uWave.value = still ? 0.6 : 1 - A * 0.92;
    uni.uSweep.value = (state.clock.elapsedTime - S.sweep0) / SWEEP_S;
    const amp = uni.uWave.value;

    if (!still) S.rot += (dt * Math.PI * 2) / TURN;
    const tiltOn = motion.pointer.inside && !still && !motion.coarse && !motion.editing;
    S.tx = damp(S.tx, tiltOn ? motion.pointer.x : 0, 2.5, dt);
    S.ty = damp(S.ty, tiltOn ? motion.pointer.y : 0, 2.5, dt);
    og.rotation.set(LEAN - S.ty * TILT * DEG, S.tx * TILT * DEG, 0);
    sg.rotation.set(0, S.rot, 0);
    og.updateMatrixWorld();

    const hero = heroLinks.hero;
    if (!hero || !vr) return;
    const hr = hero.getBoundingClientRect();
    const toScreen = (v: THREE.Vector3) => { v.project(camera); return { x: vr.left - hr.left + ((v.x + 1) / 2) * vr.width, y: vr.top - hr.top + ((1 - v.y) / 2) * vr.height }; };
    camera.getWorldPosition(camPos);
    const facingOf = (u: number, v: number) => { surf(u, v, tmp).applyMatrix4(sg.matrixWorld); norm(u, v, tmpN).transformDirection(sg.matrixWorld); return tmpN.dot(tmp2.copy(camPos).sub(tmp).normalize()); };
    // the static anchors live in the tilted frame; the wave still moves under them, in the shell's own (spinning) uv
    // (a fixed direction u in the tilted frame is u + rot on the spinning shell, so the wave there uses that)
    const anchor = (u: number, v: number) => {
      surf(u, v, tmp).addScaledVector(norm(u, v, tmpN2), wave(u + S.rot, v, S.t) * amp);
      return toScreen(tmp.applyMatrix4(og.matrixWorld));
    };

    // cables: label → junction (a named part of the engine) → a fan of branches onto the rim
    heroLinks.labels.forEach((L, i) => {
      if (!L.el) return;
      const same = heroLinks.labels.filter((x) => x.side === L.side), k = same.indexOf(L), m = Math.max(1, same.length - 1);
      const lr = L.el.getBoundingClientRect();
      const sx = (L.side < 0 ? lr.right + 8 : lr.left - 8) - hr.left, sy = lr.top - hr.top + 13;
      at(L.start, sx, sy);
      const cu = L.side < 0 ? Math.PI - 0.3 - (k / m) * 0.75 : 0.35 + (k / m) * 0.7;
      const cv = 0.75 - (k / m) * 1.5;
      const ends: { x: number; y: number; vis: number; red: boolean }[] = L.strands.map((_, j) => {
        if (L.id === "check" && j === 0) {
          const vis = clamp01(facingOf(HOT[0], HOT[1]) * 2.2 + 0.35);
          onShell(HOT[0], HOT[1], S.t, amp, tmp).applyMatrix4(sg.matrixWorld);
          return { ...toScreen(tmp), vis, red: A < 0.5 };
        }
        const u = cu + (j - (L.strands.length - 1) / 2) * 0.13 * (L.side < 0 ? -1 : 1), v = cv + ((j % 3) - 1) * 0.3;
        return { ...anchor(u, v), vis: 1, red: false };
      });
      const valid = ends.filter((e) => Number.isFinite(e.x));
      if (!valid.length) return;
      const mx = valid.reduce((s, e) => s + e.x, 0) / valid.length, my = valid.reduce((s, e) => s + e.y, 0) / valid.length;
      const jx = sx + (mx - sx) * 0.42;
      // left junctions sit above their label line, clear of the plain card below
      const jy = L.side < 0 ? Math.min(sy + (my - sy) * 0.35, sy - 38) : sy + (my - sy) * 0.35;
      const tk = Math.abs(jx - sx) * 0.55;
      const t1x = sx - L.side * tk, t2x = jx + L.side * tk * 0.6;
      L.trunk?.setAttribute("d", `M ${P(sx, sy)} C ${P(t1x, sy)}, ${P(t2x, jy)}, ${P(jx, jy)}`);
      at(L.junction, jx, jy); at(L.halo, jx, jy);
      if (L.halo) op(L.halo, 0.16 + (still ? 0 : 0.08 * Math.sin(S.t * 2.1 + i)));
      // right tags hang to the left of their junction, away from the label column
      if (L.jtag) L.jtag.style.transform = L.side < 0
        ? `translate3d(${jx.toFixed(1)}px, ${(jy - 13).toFixed(1)}px, 0) translate(-50%, -100%)`
        : `translate3d(${(jx - 14).toFixed(1)}px, ${jy.toFixed(1)}px, 0) translate(-100%, -50%)`;
      L.beads.forEach((bd, n) => {
        if (!bd) return;
        if (still) return op(bd, 0);
        const q = (S.t / 2.6 + i * 0.31 + n * 0.5) % 1, e = q * q * (3 - 2 * q);
        at(bd, bez(e, sx, t1x, t2x, jx), bez(e, sy, sy, jy, jy)); op(bd, Math.sin(Math.PI * q));
      });
      L.strands.forEach((st, j) => {
        const e = ends[j];
        if (!st.path || !Number.isFinite(e.x)) return;
        const dx = e.x - jx, c1x = jx + dx * 0.35, c1y = jy + (j - 2.5) * 9, c2x = e.x - dx * 0.25 + L.side * 14, c2y = e.y;
        st.path.setAttribute("d", `M ${P(jx, jy)} C ${P(c1x, c1y)}, ${P(c2x, c2y)}, ${P(e.x, e.y)}`);
        if (L.id === "check" && j === 0) st.path.style.stroke = e.red ? "rgba(229,72,77,0.7)" : "rgba(244,246,249,0.34)";
        op(st.path, e.vis);
        at(st.node, e.x, e.y); op(st.node, e.vis);
        const kq = 0.42 + (j % 3) * 0.12;
        at(st.knot, bez(kq, jx, c1x, c2x, e.x), bez(kq, jy, c1y, c2y, e.y)); op(st.knot, 0.85 * e.vis);
        if (st.bead) {
          if (still) op(st.bead, 0);
          else {
            const q = (S.t / (1.9 + j * 0.37) + i * 0.23 + j * 0.19) % 1, ee = q * q * (3 - 2 * q);
            at(st.bead, bez(ee, jx, c1x, c2x, e.x), bez(ee, jy, c1y, c2y, e.y)); op(st.bead, Math.sin(Math.PI * q) * e.vis);
          }
        }
      });
    });

    // tags pinned to the shell
    heroLinks.tags.forEach((T) => {
      if (!T.el) return;
      let vis = 1, dx = 26, dy = -34;
      if (T.kind === "finding") {
        vis = clamp01(facingOf(HOT[0], HOT[1]) * 2.5 + 0.2);
        onShell(HOT[0], HOT[1], S.t, amp, tmp).applyMatrix4(sg.matrixWorld);
        T.el.dataset.sealed = A > 0.5 ? "1" : "0";
        dx = 30; dy = -40;
      } else if (T.kind === "antenna") {
        const [u, v] = ANTENNA;
        vis = clamp01(facingOf(u, v) * 1.5 + 0.9);
        onShell(u, v, S.t, amp, tmp).addScaledVector(norm(u, v, tmpN), 1.05 * (1 - A)).applyMatrix4(sg.matrixWorld);
        dx = 18; dy = -30;
      } else {
        tmp.set(0, r + 0.55, -R * 0.35).applyMatrix4(og.matrixWorld);
        dx = 0; dy = -36;
      }
      const a = toScreen(tmp);
      if (!Number.isFinite(a.x)) return;
      const tx = a.x + dx, ty = a.y + dy;
      T.el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) translate(${dx === 0 ? "-50%" : dx < 0 ? "-100%" : "0"}, -100%)`;
      T.el.style.opacity = vis.toFixed(3);
      T.line?.setAttribute("d", `M ${P(a.x, a.y)} L ${P(tx, ty)}${dx ? ` L ${P(tx + Math.sign(dx) * 10, ty)}` : ""}`);
      op(T.line, 0.6 * vis);
    });

    // the plain card → shell → sealed card data line, and the cards' tilt
    tmp.set(0, 0, 0).applyMatrix4(og.matrixWorld);
    const c = toScreen(tmp);
    if (Number.isFinite(c.x) && Number.isFinite(c.y)) heroLinks.center = c;
    const fade = 1 - clamp01(motion.heroExit * 2.2);
    const [ca, cb] = heroLinks.cards;
    heroLinks.cards.forEach((card) => {
      if (card) card.style.transform = `perspective(900px) rotateY(${(S.tx * TILT * 0.5).toFixed(2)}deg) rotateX(${(S.ty * TILT * 0.5).toFixed(2)}deg)`;
    });
    if (ca && cb && heroLinks.path && Number.isFinite(c.x)) {
      const ar = ca.getBoundingClientRect(), br = cb.getBoundingClientRect();
      const ax = ar.right - hr.left, ay = ar.top - hr.top + ar.height * 0.35;
      const bx = br.left - hr.left, by = br.top - hr.top + br.height * 0.4;
      heroLinks.path.setAttribute("d", `M ${P(ax, ay)} C ${P(ax + 70, ay)}, ${P(c.x - 80, c.y)}, ${P(c.x, c.y)} S ${P(bx - 70, by)}, ${P(bx, by)}`);
      heroLinks.path.style.opacity = String(0.5 * fade);
      const d = heroLinks.dot;
      if (d) {
        const q = (performance.now() - heroLinks.sealedAt) / 1100;
        if (heroLinks.sealedAt > 0 && q >= 0 && q <= 1 && !still) {
          const pt = heroLinks.path.getPointAtLength(heroLinks.path.getTotalLength() * expoOut(q));
          at(d, pt.x, pt.y); op(d, fade * Math.sin(Math.PI * q));
        } else op(d, 0);
      }
    }
  });

  return (
    <group ref={outer} scale={small ? 0.78 : 0.74}>
      <group ref={spin}>
        <points geometry={pts} material={mats.points} frustumCulled={false} />
        <lineSegments geometry={spikes.lines} material={mats.lines} frustumCulled={false} />
        <points geometry={spikes.tips} material={mats.tips} frustumCulled={false} />
        <points geometry={spikes.tips} material={mats.pulse} frustumCulled={false} />
      </group>
    </group>
  );
}
