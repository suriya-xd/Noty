import type { FC } from "react";
import type { LucideIcon } from "lucide-react";
import { Bold, Code, Heading, Italic, Link2, List, ListChecks, ListOrdered, Quote, Strikethrough, Table2 } from "lucide-react";
import type { FormatKind } from "./editorCommands";

type FormatButton = { kind: FormatKind; label: string; shortcut?: string; icon?: LucideIcon; text?: string } | "divider";

/** Toolbar order, for the desktop toolbar here and the bars the phone and tablet draw themselves. */
export const FORMAT_BUTTONS: FormatButton[] = [
  { kind: "bold", label: "Bold", shortcut: "Ctrl/Cmd+B", icon: Bold },
  { kind: "italic", label: "Italic", shortcut: "Ctrl/Cmd+I", icon: Italic },
  { kind: "strike", label: "Strikethrough", icon: Strikethrough },
  { kind: "code", label: "Inline code", icon: Code },
  "divider",
  { kind: "heading", label: "Heading", icon: Heading },
  { kind: "bullet", label: "Bulleted list", icon: List },
  { kind: "numbered", label: "Numbered list", icon: ListOrdered },
  { kind: "task", label: "Task list", icon: ListChecks },
  { kind: "quote", label: "Quote", icon: Quote },
  "divider",
  { kind: "wikilink", label: "Link to a note", text: "[[ ]]" },
  { kind: "link", label: "Web link", shortcut: "Ctrl/Cmd+K", icon: Link2 },
  "divider",
  { kind: "table", label: "Insert table", icon: Table2 },
];

export const FormatToolbar: FC<{ onFormat: (kind: FormatKind) => void }> = ({ onFormat }) => (
  <div
    role="toolbar"
    aria-label="Formatting"
    className="h-9 px-4 border-b border-rule bg-page flex items-center gap-0.5 shrink-0 select-none overflow-x-auto"
  >
    {FORMAT_BUTTONS.map((b, i) =>
      b === "divider" ? (
        <span key={`d${i}`} className="w-px h-4 bg-rule-2 mx-1.5 shrink-0" />
      ) : (
        <button
          key={b.kind}
          type="button"
          title={b.shortcut ? `${b.label} (${b.shortcut})` : b.label}
          aria-label={b.label}
          // Keep the selection in the editor while the button is pressed.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormat(b.kind)}
          className="h-7 min-w-7 px-1.5 shrink-0 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-rule transition-colors cursor-pointer"
        >
          {b.icon ? <b.icon className="w-4 h-4" /> : <span className="font-mono text-[11px] font-semibold">{b.text}</span>}
        </button>
      )
    )}
  </div>
);
