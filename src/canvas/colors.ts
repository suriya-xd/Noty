import type { CanvasColor, CanvasPresetColor } from "./types";

export const PRESET_COLOR_MAP: Record<CanvasPresetColor, { hex: string; name: string; bg: string; border: string }> = {
  "1": { hex: "#ef4444", name: "Red", bg: "rgba(239, 68, 68, 0.15)", border: "rgba(239, 68, 68, 0.8)" },
  "2": { hex: "#f97316", name: "Orange", bg: "rgba(249, 115, 22, 0.15)", border: "rgba(249, 115, 22, 0.8)" },
  "3": { hex: "#eab308", name: "Yellow", bg: "rgba(234, 179, 8, 0.15)", border: "rgba(234, 179, 8, 0.8)" },
  "4": { hex: "#10b981", name: "Green", bg: "rgba(16, 185, 129, 0.15)", border: "rgba(16, 185, 129, 0.8)" },
  "5": { hex: "#06b6d4", name: "Cyan", bg: "rgba(6, 182, 212, 0.15)", border: "rgba(6, 182, 212, 0.8)" },
  "6": { hex: "#a855f7", name: "Purple", bg: "rgba(168, 85, 247, 0.15)", border: "rgba(168, 85, 247, 0.8)" },
};

/** The actual colour of a preset ("1" to "6") or hex colour. */
export function resolveCanvasColor(color?: CanvasColor): string | undefined {
  if (!color) return undefined;
  return PRESET_COLOR_MAP[color as CanvasPresetColor]?.hex ?? color;
}

/** A coloured card's background tint and border. */
export function cardColors(color: CanvasColor): { bg: string; border: string } {
  return PRESET_COLOR_MAP[color as CanvasPresetColor] ?? { bg: `${color}18`, border: color };
}
