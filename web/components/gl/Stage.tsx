"use client";
import { useEffect, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { View } from "@react-three/drei";
import * as THREE from "three";

// One WebGL context for the whole page. Each 3D spot is a drei <View> tracking a DOM box.
// When none of the tracked boxes is on screen, the loop stops entirely.
const tracked = new Set<Element>();
const visible = new Set<Element>();
let io: IntersectionObserver | null = null;
let notify: ((on: boolean) => void) | null = null;

export function trackView(el: Element | null) {
  if (!el) return () => {};
  tracked.add(el);
  io?.observe(el);
  return () => { tracked.delete(el); visible.delete(el); io?.unobserve(el); notify?.(visible.size > 0); };
}

export function Stage() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    notify = setOn;
    io = new IntersectionObserver((entries) => {
      for (const e of entries) e.isIntersecting ? visible.add(e.target) : visible.delete(e.target);
      setOn(visible.size > 0);
    }, { rootMargin: "120px 0px" });
    tracked.forEach((el) => io!.observe(el));
    return () => { io?.disconnect(); io = null; notify = null; };
  }, []);
  return (
    <Canvas
      className="stage-canvas !fixed inset-0 !h-[100lvh] !w-screen"
      style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 5 }}
      frameloop={on ? "always" : "never"}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; gl.setClearColor(0x000000, 0); }}
    >
      <View.Port />
    </Canvas>
  );
}
