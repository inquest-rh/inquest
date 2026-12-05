"use client";
import { useEffect } from "react";
import Lenis from "lenis";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { motion } from "@/lib/motion";
import { HEADER, SCROLL_TO, easeOut } from "@/lib/anim";
import { flyTo } from "./World";

gsap.registerPlugin(ScrollTrigger);
let lenis: Lenis | null = null;
export const getLenis = () => lenis;
/** Until this time (ms) a scroll was started by a click, so the header stays put. */
export const autoScroll = { until: 0 };

/** Scrolls to a section (or a pixel offset) below the sticky header and records the hash without a jump. */
export function scrollToHash(hash: string, y?: number) {
  // the canvas: fly there instead of scrolling
  if (document.documentElement.classList.contains("canvas")) { if (hash) { flyTo(hash); history.replaceState(null, "", hash === "#top" ? location.pathname : hash); } return; }
  const hit = !hash || hash === "#top" ? null : document.querySelector<HTMLElement>(hash);
  // a block inside a pinned section scrolls to the section's start, then takes focus
  const el = hit?.dataset.scrollTo ? document.querySelector<HTMLElement>(hit.dataset.scrollTo) : hit;
  if (hit && hit !== el) setTimeout(() => hit.focus({ preventScroll: true }), SCROLL_TO.duration * 1000 + 50);
  if (hash !== "#top" && !el && y == null) return;
  if (!hash) { /* pixel target only, no hash */ }
  autoScroll.until = performance.now() + SCROLL_TO.duration * 1000 + 200;
  const target = y ?? (el ? el.getBoundingClientRect().top + window.scrollY - HEADER.offset : 0);
  if (lenis) lenis.scrollTo(target, { duration: SCROLL_TO.duration, easing: easeOut });
  else window.scrollTo({ top: target, behavior: motion.reduced ? "auto" : "smooth" });
  if (hash.startsWith("#")) history.replaceState(null, "", hash === "#top" ? location.pathname : hash);
}

/** Lenis drives the scroll, GSAP's ticker drives Lenis, ScrollTrigger reads Lenis: one clock for everything. */
export function SmoothScroll() {
  useEffect(() => {
    motion.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    motion.coarse = window.matchMedia("(hover: none), (max-width: 899px)").matches;
    if (document.documentElement.classList.contains("canvas")) return; // the World moves the page
    // a hash in the address on load lands below the header, after layout settles
    if (location.hash) setTimeout(() => scrollToHash(location.hash), 120);
    if (motion.reduced) return;
    lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9, smoothWheel: true });
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (t: number) => lenis?.raf(t * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    return () => { gsap.ticker.remove(tick); lenis?.destroy(); lenis = null; };
  }, []);
  return null;
}
