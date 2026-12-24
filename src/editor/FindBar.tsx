import { useEffect, useRef } from "react";
import type { FC } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

interface FindBarProps {
  query: string;
  count: number;
  /** Index of the current match; -1 when there is none. */
  current: number;
  /** Buttons sized for fingers. */
  touch: boolean;
  /** Advances each time the box should take the focus. 0: leave it, so no keyboard opens. */
  focusRequest: number;
  onQuery: (query: string) => void;
  onStep: (by: 1 | -1) => void;
  onClose: () => void;
}

/** Find in note, above its text. */
export const FindBar: FC<FindBarProps> = ({ query, count, current, touch, focusRequest, onQuery, onStep, onClose }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusRequest) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  const button = `${touch ? "w-11 h-11 rounded-xl" : "w-7 h-7 rounded-md cursor-pointer"} shrink-0 flex items-center justify-center text-ink-2 hover:bg-rule hover:text-ink-hi active:bg-rule-2 disabled:text-faint disabled:hover:bg-transparent`;
  const icon = touch ? "w-5 h-5" : "w-4 h-4";
  return (
    <div
      data-find-bar
      role="search"
      aria-label="Find in note"
      className={`shrink-0 flex items-center border-b border-rule ${touch ? "h-16 pl-3 pr-1 bg-page" : "h-10 gap-1 pl-6 pr-4 bg-leaf"}`}
    >
      {/* On touch a rounded box, like the notes search. */}
      <div
        className={`flex-1 min-w-0 flex items-center ${
          touch ? "h-11 pl-3.5 pr-3 rounded-full bg-leaf-2 border border-rule-2 focus-within:border-sky-500 transition-colors" : ""
        }`}
      >
        <Search className={`w-4 h-4 shrink-0 ${touch ? "text-soft" : "text-muted"}`} />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            onStep(e.shiftKey ? -1 : 1);
          }}
          placeholder="Find in note"
          aria-label="Find in note"
          enterKeyHint="next"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className={`flex-1 min-w-0 px-2 bg-transparent text-ink-hi placeholder:text-muted outline-none select-text ${touch ? "h-full text-[16px]" : "h-7 text-[13px]"}`}
        />
        <span aria-live="polite" className={`shrink-0 px-1 tabular-nums text-soft ${touch ? "text-[13px]" : "text-xs"}`}>
          {query.trim() && (count ? `${current + 1} of ${count}` : "No matches")}
        </span>
      </div>
      {(
        [
          { label: "Previous match", icon: ChevronUp, by: -1 },
          { label: "Next match", icon: ChevronDown, by: 1 },
        ] as const
      ).map((b) => (
        <button
          key={b.label}
          type="button"
          aria-label={b.label}
          title={b.label}
          disabled={!count}
          // The focus stays where it is, and with it the keyboard.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onStep(b.by)}
          className={button}
        >
          <b.icon className={icon} />
        </button>
      ))}
      <button type="button" aria-label="Close find" title="Close (Esc)" onClick={onClose} className={button}>
        <X className={icon} />
      </button>
    </div>
  );
};
