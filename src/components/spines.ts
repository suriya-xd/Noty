import type { CSSProperties } from "react";

/**
 * Bookcloth colours for folder spines, picked from the folder's name so a folder keeps its colour.
 * Deep and dusty, so they read on the dark page without glowing.
 */
const SPINES = ["#dc2626", "#059669", "#2563eb", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#65a30d"];

export function spineColour(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return SPINES[h % SPINES.length];
}

/** A cloth spine: the folder's colour with a light edge, a shaded fold and a fine weave. */
export function clothStyle(name: string): CSSProperties {
  return {
    backgroundColor: spineColour(name),
    backgroundImage:
      "linear-gradient(90deg, rgba(255,255,255,0.10), rgba(0,0,0,0) 40%, rgba(0,0,0,0.28)), repeating-linear-gradient(0deg, rgba(0,0,0,0.08) 0 2px, rgba(0,0,0,0) 2px 4px)",
  };
}
