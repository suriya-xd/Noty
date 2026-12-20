import { useState } from "react";
import type { FC } from "react";
import { ArrowUpDown, Check, RotateCcw, Sparkles } from "lucide-react";
import { SORT_LABEL, SORT_MODES } from "../../notes/customOrder";
import type { SortMode } from "../../notes/customOrder";

/** The button and menu for how the notes are ordered. */
export const SortMenu: FC<{ mode: SortMode; onChange: (mode: SortMode) => void; onReset: () => void }> = ({
  mode,
  onChange,
  onReset,
}) => {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button
        id="btn-sidebar-sort"
        onClick={() => setOpen(!open)}
        title={`Sort mode: ${SORT_LABEL[mode]}`}
        aria-label="Sort options"
        className={`p-1.5 rounded-md transition-all cursor-pointer active:scale-95 ${
          open || mode === "custom"
            ? "text-sky-400 bg-sky-500/10 border border-sky-500/30"
            : "text-zinc-400 hover:text-zinc-200 hover:bg-rule border border-transparent"
        }`}
      >
        <ArrowUpDown className="w-4 h-4" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={close} />
          <div
            onClick={close}
            className="absolute right-2 top-full mt-1 w-52 bg-leaf border border-rule-2 rounded-xl shadow-2xl py-1 z-50 text-xs m-pop-in"
          >
            <div className="px-3 py-1.5 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider border-b border-rule">
              Sort Order
            </div>
            {SORT_MODES.map((m) => (
              <button
                key={m}
                onClick={() => onChange(m)}
                className={`w-full px-3 py-1.5 flex items-center justify-between text-left hover:bg-rule cursor-pointer ${
                  mode === m ? "text-sky-400 font-medium bg-sky-500/10" : "text-zinc-300"
                }`}
              >
                <span className="flex items-center gap-2">
                  {m === "custom" && <Sparkles className="w-3.5 h-3.5 text-sky-400" />}
                  {SORT_LABEL[m]}
                </span>
                {mode === m && <Check className="w-3.5 h-3.5 text-sky-400" />}
              </button>
            ))}
            <div className="border-t border-rule my-1" />
            <button
              onClick={onReset}
              className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-zinc-400 hover:text-amber-400 hover:bg-rule cursor-pointer"
            >
              <RotateCcw className="w-3 h-3 text-zinc-500" />
              <span>Reset custom order</span>
            </button>
          </div>
        </>
      )}
    </>
  );
};
