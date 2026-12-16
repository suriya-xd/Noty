import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FC, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { useBackLayer } from "../../utils/backNavigation";
import { inScrolledDown, place, settle, settleMs, shouldCommit, useKeptWhileClosing, useSwipe } from "./gestures";

/**
 * Shared touch primitives for the mobile shell: a bottom sheet, action rows,
 * and sheet-based replacements for the native prompt()/confirm() dialogs.
 */

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
}

/** How dark the page behind an open sheet gets. */
const BACKDROP = 0.6;

/**
 * A sheet that rises from the bottom edge. Pull it down to put it away: it follows the finger, and
 * the page behind brightens in step. Closed any other way, it slides back down with what it showed.
 */
export const Sheet: FC<SheetProps> = ({ open, onClose, title, subtitle, children }) => {
  useBackLayer(open, onClose);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const [mounted, setMounted] = useState(open);
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLButtonElement>(null);
  const pulledAway = useRef(false);
  const shown = useKeptWhileClosing({ title, subtitle, children }, open);

  const height = () => panel.current?.offsetHeight || 400;
  const setBackdrop = (progress: number, ms?: number) =>
    ms === undefined
      ? place(backdrop.current, { opacity: String(progress * BACKDROP) })
      : settle(backdrop.current, { opacity: String(progress * BACKDROP) }, ms);

  useLayoutEffect(() => {
    if (open) {
      if (!mounted) {
        setMounted(true);
        return;
      }
      pulledAway.current = false;
      panel.current?.getBoundingClientRect();
      void settle(panel.current, { transform: "translateY(0)" });
      void setBackdrop(1, 340);
      return;
    }
    if (!mounted) return;
    if (pulledAway.current) {
      pulledAway.current = false;
      setMounted(false);
      return;
    }
    let cancelled = false;
    void Promise.all([settle(panel.current, { transform: "translateY(100%)" }, 280), setBackdrop(0, 280)]).then(() => {
      if (!cancelled) setMounted(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mounted]);

  useSwipe(panel, {
    axis: "y",
    enabled: mounted && open,
    // Inside a list that's scrolled down, pulling down scrolls it back up first.
    accept: (e, el) => !inScrolledDown(e.target, el),
    onMove: (d) => {
      place(panel.current, { transform: `translateY(${d}px)` });
      setBackdrop(1 - d / height());
    },
    onEnd: (d, v) => {
      const h = height();
      if (shouldCommit(d, h, v)) {
        const ms = settleMs(h - d, v);
        pulledAway.current = true;
        void Promise.all([settle(panel.current, { transform: "translateY(100%)" }, ms), setBackdrop(0, ms)]).then(onClose);
      } else {
        void settle(panel.current, { transform: "translateY(0)" });
        void setBackdrop(1, 340);
      }
    },
  });

  if (!mounted) return null;

  return (
    <div
      className={`fixed inset-0 z-[60] flex flex-col justify-end ${open ? "" : "pointer-events-none"}`}
      role="dialog"
      aria-modal="true"
      aria-label={shown.title}
    >
      <button
        ref={backdrop}
        type="button"
        aria-label="Close"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black cursor-default"
        style={{ opacity: 0 }}
      />
      <div
        ref={panel}
        className="relative bg-leaf border-t border-rule-2 rounded-t-[28px] shadow-[0_-16px_48px_rgba(0,0,0,0.5)] max-h-[85dvh] flex flex-col w-full max-w-xl mx-auto"
        style={{ transform: "translateY(100%)" }}
      >
        {/* The grip: a hint that the sheet can be pulled down. */}
        <div className="pt-2.5 pb-1 flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-rule-2" />
        </div>
        {shown.title && (
          <div className="px-5 pt-1 pb-3 shrink-0">
            <h2 className="font-headline text-[19px] font-semibold text-ink-hi truncate">{shown.title}</h2>
            {shown.subtitle && <p className="text-[13px] text-soft mt-0.5 truncate">{shown.subtitle}</p>}
          </div>
        )}
        <div className="overflow-y-auto overscroll-contain px-3 pb-3">{shown.children}</div>
        <div className="pb-safe shrink-0" />
        {/* Covers the gap under the sheet while it springs past its resting place. */}
        <div aria-hidden className="absolute left-0 right-0 top-full h-24 bg-leaf" />
      </div>
    </div>
  );
};

interface SheetActionProps {
  icon: LucideIcon;
  label: string;
  hint?: string;
  tone?: "default" | "danger" | "accent";
  disabled?: boolean;
  selected?: boolean;
  onClick: () => void;
}

export const SheetAction: FC<SheetActionProps> = ({
  icon: Icon,
  label,
  hint,
  tone = "default",
  disabled,
  selected,
  onClick,
}) => {
  const color =
    tone === "danger" ? "text-red-400" : tone === "accent" || selected ? "text-sky-400" : "text-ink";
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`w-full min-h-[52px] px-3 rounded-xl flex items-center gap-3.5 text-left transition-colors active:bg-rule disabled:opacity-35 disabled:active:bg-transparent ${
        selected ? "bg-sky-500/10" : ""
      }`}
    >
      <Icon className={`w-5 h-5 shrink-0 ${tone === "default" && !selected ? "text-soft" : color}`} />
      <span className="flex-1 min-w-0">
        <span className={`block text-[15px] font-medium truncate ${color}`}>{label}</span>
        {hint && <span className="block text-[13px] text-soft truncate">{hint}</span>}
      </span>
    </button>
  );
};

interface TextPromptSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel: string;
  /** Shown after the input, e.g. ".md" */
  suffix?: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
}

export const TextPromptSheet: FC<TextPromptSheetProps> = ({
  open,
  title,
  subtitle,
  initialValue = "",
  placeholder,
  confirmLabel,
  suffix,
  onSubmit,
  onClose,
}) => {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  const trimmed = value.trim();
  const invalid = /[\\/:*?"<>|]/.test(trimmed);
  const canSubmit = trimmed.length > 0 && !invalid;

  return (
    <Sheet open={open} onClose={onClose} title={title} subtitle={subtitle}>
      <form
        className="px-2 pt-1 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) onSubmit(trimmed);
        }}
      >
        <div
          className={`flex items-center h-12 rounded-xl bg-page border px-3.5 ${
            invalid ? "border-red-500/70" : "border-rule-2 focus-within:border-sky-500"
          }`}
        >
          <input
            autoFocus
            type="text"
            value={value}
            placeholder={placeholder}
            onChange={(e) => setValue(e.target.value)}
            enterKeyHint="done"
            autoCapitalize="sentences"
            autoComplete="off"
            className="flex-1 min-w-0 bg-transparent text-ink-hi placeholder:text-muted outline-none select-text"
          />
          {suffix && <span className="text-[14px] text-muted font-mono pl-2 shrink-0">{suffix}</span>}
        </div>
        {invalid && (
          <p className="text-[13px] text-red-400 px-1">{'Names can\'t contain \\ / : * ? " < > |'}</p>
        )}
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-12 rounded-xl bg-rule text-ink text-[15px] font-medium active:bg-rule-2"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="flex-1 h-12 rounded-xl bg-sky-500 text-on-accent text-[15px] font-semibold active:bg-sky-400 disabled:opacity-40"
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </Sheet>
  );
};

interface ConfirmSheetProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

export const ConfirmSheet: FC<ConfirmSheetProps> = ({ open, title, message, confirmLabel, onConfirm, onClose }) => (
  <Sheet open={open} onClose={onClose} title={title}>
    <div className="px-2 space-y-4">
      <p className="text-[15px] leading-relaxed text-soft">{message}</p>
      <div className="flex gap-2.5">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 h-12 rounded-xl bg-rule text-ink text-[15px] font-medium active:bg-rule-2"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="flex-1 h-12 rounded-xl bg-red-500/90 text-white text-[15px] font-semibold active:bg-red-500"
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  </Sheet>
);
