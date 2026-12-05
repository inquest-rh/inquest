// Shared mutable motion state. Written by DOM listeners and ScrollTrigger, read inside useFrame.
// Nothing here triggers a React render: the animation loop mutates refs only.

export const motion = {
  heroExit: 0,          // 0 at the top, 1 once the hero has scrolled away
  pointer: { x: 0, y: 0, inside: false }, // NDC inside the hero shell view
  hold: false,          // press-and-hold: the shell seals
  reduced: false,
  editing: false,      // typing in the hero editor: the cards hold still
  coarse: false,       // touch or narrow screen: no tilt, no pinning
  canvas: false        // desktop: the page is a 2D canvas you pan in any direction, not a scroll
};

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const damp = (cur: number, target: number, lambda: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));
