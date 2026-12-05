// Every motion knob on the landing page, in one place. Durations in ms unless noted.
export const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 4); // JS twin of EASE for rAF tweens and Lenis

export const REVEAL = { ms: 800, y: 14, stagger: 80, lineMs: 900, lineStagger: 90, rootMargin: "0px 0px -12% 0px" };
export const HEADER = { offset: 72, hideAfter: 220, glassAfter: 24 };
export const SCROLL_TO = { duration: 1.25 }; // seconds, Lenis
export const SCRAMBLE = { ms: 600 };
export const COUNT = { ms: 1100, small: 260 }; // count-ups; `small` for live byte counters
export const TILT = { deg: 6 };
export const MAGNET = { px: 6 };
export const TYPE = { lineMs: 55 }; // verdict lines typing in, per line

export const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const coarse = () => typeof window !== "undefined" && window.matchMedia("(hover: none), (max-width: 899px)").matches;
