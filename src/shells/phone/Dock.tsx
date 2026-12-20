import type { FC } from "react";
import type { LucideIcon } from "lucide-react";
import { BookOpen, Home, Inbox, PenLine, Plus } from "lucide-react";
import type { Tab } from "./usePhoneNavigation";
import type { TabPager } from "./useTabPager";

/** The tabs, left to right, as they sit in the dock and side by side under a swipe. */
export const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "dashboard", label: "Home", icon: Home },
  { id: "notes", label: "Notes", icon: BookOpen },
  { id: "inbox", label: "Inbox", icon: Inbox },
];

interface DockProps {
  tab: Tab;
  onChoose: (tab: Tab) => void;
  pager: TabPager;
  landscape: boolean;
  inboxCount: number;
  onNew: () => void;
  onRough: () => void;
}

/** The tabs with the New and Rough buttons: along the bottom, or down the left edge on its side. */
export const Dock: FC<DockProps> = ({ tab, onChoose, pager, landscape, inboxCount, onNew, onRough }) => {
  const dockTabs = (
    <div
      ref={pager.tabsRef}
      data-axis={landscape ? "y" : "x"}
      className={`relative bg-leaf border border-rule p-1 flex touch-none ${
        landscape ? "w-[72px] flex-col rounded-[22px]" : "flex-1 min-w-0 h-14 rounded-[20px]"
      }`}
      {...pager.tabPointer}
    >
      <span
        ref={pager.indicatorRef}
        aria-hidden
        className={`absolute rounded-[16px] bg-rule-2 will-change-transform ${landscape ? "left-1 right-1 top-1" : "top-1 bottom-1 left-1"}`}
        style={{ transformOrigin: "50% 50%" }}
      />
      {TABS.map((t) => {
        const active = t.id === tab;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChoose(t.id)}
            aria-current={active ? "page" : undefined}
            aria-label={t.id === "inbox" ? `Inbox, ${inboxCount} to file` : undefined}
            className={`relative z-[1] flex flex-col items-center justify-center gap-0.5 rounded-[16px] transition-colors ${
              landscape ? "h-[52px] w-full" : "flex-1 min-w-0"
            } ${active ? "text-ink-hi" : "text-soft active:text-ink-hi"}`}
          >
            <span className="relative">
              <t.icon className="w-5 h-5" />
              {t.id === "inbox" && inboxCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-sky-500 text-[10px] leading-4 font-semibold text-on-accent text-center">
                  {inboxCount > 99 ? "99+" : inboxCount}
                </span>
              )}
            </span>
            <span className={`text-[11px] ${active ? "font-semibold" : "font-medium"}`}>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
  const newButton = (
    <button
      type="button"
      onClick={onNew}
      aria-label="New note, folder or canvas"
      className={`m-press shrink-0 rounded-[20px] bg-leaf border border-rule text-ink-hi flex flex-col items-center justify-center gap-0.5 ${
        landscape ? "w-[72px] h-[52px]" : "w-14 h-14"
      }`}
    >
      <Plus className="w-5 h-5" strokeWidth={2.25} />
      <span className="text-[11px] font-medium text-soft">New</span>
    </button>
  );
  const roughButton = (
    <button
      type="button"
      onClick={onRough}
      aria-label="New rough note"
      className={`m-press shrink-0 rounded-[20px] bg-sky-500 text-on-accent flex flex-col items-center justify-center gap-0.5 shadow-[0_6px_20px_rgba(0,0,0,0.35)] ${
        landscape ? "w-[72px] h-14" : "w-16 h-14"
      }`}
    >
      <PenLine className="w-5 h-5" strokeWidth={2.25} />
      <span className="text-[11px] font-semibold">Rough</span>
    </button>
  );
  return landscape ? (
    // On its side: a rail down the left edge, clear of a camera cutout there. The tabs at the top,
    // where the thumb holding that edge reaches; writing at the bottom.
    <nav aria-label="Primary" className="shrink-0 h-full bg-page border-r border-rule pl-safe pt-safe pb-safe">
      <div className="h-full w-[88px] py-2 flex flex-col items-center gap-2 overflow-hidden">
        {dockTabs}
        <span className="flex-1 min-h-0" />
        {newButton}
        {roughButton}
      </div>
    </nav>
  ) : (
    <nav aria-label="Primary" className="shrink-0 bg-page pb-safe">
      <div className="h-[72px] px-3 flex items-center gap-2">
        {dockTabs}
        {newButton}
        {roughButton}
      </div>
    </nav>
  );
};
