import { useEffect, useState } from "react";
import type { FC, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { FileText, LayoutGrid } from "lucide-react";
import { isCanvas } from "../../notes/paths";

/** The window's width, kept current. */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

/** From this width the tablet shows navigation, list and page side by side. */
export const WIDE_PX = 1000;

/** The icon and its colour for a note or canvas: canvases purple, notes soft. */
export function itemLook(path: string): { icon: LucideIcon; tint: string } {
  if (isCanvas(path)) return { icon: LayoutGrid, tint: "text-purple-300" };
  return { icon: FileText, tint: "text-soft" };
}

/** A square 44px icon button with the tablet's press. */
export const TIconButton: FC<{
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  active?: boolean;
}> = ({ icon: Icon, label, onClick, active }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    aria-pressed={active}
    onClick={onClick}
    className={`t-press w-11 h-11 shrink-0 rounded-xl flex items-center justify-center ${
      active ? "bg-rule text-ink-hi" : "text-soft hover:text-ink hover:bg-rule/60 active:bg-rule-2"
    }`}
  >
    <Icon className="w-5 h-5" />
  </button>
);

/** Small capitals over a group of rows. */
export const GroupLabel: FC<{ children: ReactNode }> = ({ children }) => (
  <div className="flex items-center pl-3 pr-1 pt-5 pb-1.5">
    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{children}</span>
  </div>
);
