import { useEffect, useState } from "react";
import type { FC, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { FileText, Folder, LayoutGrid } from "lucide-react";
import type { RepoStatusPayload } from "../../types/noetic";

/** The window's width, kept current. */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(() => (typeof window === "undefined" ? 1280 : window.innerWidth));
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

/** From this width the tablet shows navigation, list and page side by side. */
export const WIDE_PX = 1000;

export const isCanvasPath = (p: string) => p.endsWith(".canvas");
export const displayName = (name: string) => name.replace(/\.(md|canvas)$/, "");
export const baseName = (path: string) => path.split("/").pop() || path;
export const parentPath = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

/** The icon and its colour for a list row: folders amber, canvases purple, notes soft. */
export function itemLook(path: string, isDirectory: boolean): { icon: LucideIcon; tint: string } {
  if (isDirectory) return { icon: Folder, tint: "text-amber-400" };
  if (isCanvasPath(path)) return { icon: LayoutGrid, tint: "text-purple-300" };
  return { icon: FileText, tint: "text-soft" };
}

/** "now", "12m", "3h", "2d", then a short date. */
export function ago(ms: number, now = Date.now()): string {
  if (!ms) return "";
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** A note's own sync mark in a list: a conflict (orange) or not yet uploaded (amber). */
export function fileMark(status: RepoStatusPayload | null, path: string): "conflict" | "waiting" | null {
  const f = status?.files.find((x) => x.path.replace(/\\/g, "/") === path);
  if (!f) return null;
  if (f.conflict) return "conflict";
  if (f.not_uploaded || f.is_modified || f.is_untracked) return "waiting";
  return null;
}

/** A square 44px icon button with the tablet's press. */
export const TIconButton: FC<{
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  className?: string;
}> = ({ icon: Icon, label, onClick, active, disabled, className = "" }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    aria-pressed={active}
    disabled={disabled}
    onClick={onClick}
    className={`t-press w-11 h-11 shrink-0 rounded-xl flex items-center justify-center disabled:text-faint ${
      active ? "bg-rule text-ink-hi" : "text-soft hover:text-ink hover:bg-rule/60 active:bg-rule-2"
    } ${className}`}
  >
    <Icon className="w-5 h-5" />
  </button>
);

/** Small capitals over a group of rows. */
export const GroupLabel: FC<{ children: ReactNode; action?: ReactNode }> = ({ children, action }) => (
  <div className="flex items-center justify-between pl-3 pr-1 pt-5 pb-1.5">
    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{children}</span>
    {action}
  </div>
);

/** "1 note", "3 notes"; an irregular plural when given. */
export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** For a line of text: "Just now", "12m ago", "3h ago", "2d ago", then a short date. */
export function agoLabel(ms: number, now = Date.now()): string {
  const t = ago(ms, now);
  if (t === "now") return "Just now";
  return /^\d+[mhd]$/.test(t) ? `${t} ago` : t;
}
