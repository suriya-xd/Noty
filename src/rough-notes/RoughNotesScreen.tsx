import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FC } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CornerDownRight,
  FilePlus2,
  Folder,
  Inbox,
  Link2,
  Loader2,
  PenLine,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { errorText } from "../lib/errorText";
import { timeAgo } from "../lib/timeAgo";
import { folderOf, isNote, linkNameOf } from "../notes/paths";
import type { VaultEntry } from "../platform/types";
import type { ShowToast } from "../ui/Toast";
import { useBackLayer } from "../platform/backNavigation";
import { place, settle, settleMs, shouldCommit, useSwipe } from "../ui/touch/gestures";
import {
  defaultAction,
  fileRoughNote,
  formatRoughContent,
  missingTargets,
  newRoughNote,
  previewOf,
  serializeRoughNote,
  titleFromFirstLine,
  undoFiling,
} from "./roughNotes";
import type { FilingChoice, RoughNote } from "./roughNotes";
import type { RoughNotes } from "./useRoughNotes";
import type { Suggestion } from "./roughSuggestions";
import { useEscapeKey } from "../ui/useEscapeKey";

export type RoughNotesRequest = { view: "inbox" } | { view: "capture"; path?: string } | { view: "file"; path: string };

interface RoughNotesScreenProps {
  /** What to show; a new object each time the screen is asked to open. */
  request: RoughNotesRequest;
  rough: RoughNotes;
  /** Every entry in the notes folder (for free names, folders and missing targets). */
  files: VaultEntry[];
  isMobile: boolean;
  /** The app has the inbox as a page (InboxPage), where this screen goes back to; otherwise it is a view in here. */
  inboxIsPage: boolean;
  onClose: () => void;
  onOpenNote: (path: string) => void;
  showToast: ShowToast;
}

const SAVE_DELAY_MS = 400;

type FilingMode = "append" | "link";

export const RoughNotesScreen: FC<RoughNotesScreenProps> = ({
  request,
  rough,
  files,
  isMobile,
  inboxIsPage,
  onClose,
  onOpenNote,
  showToast,
}) => {
  const [view, setView] = useState<RoughNotesRequest | null>(null);
  /** Where Back from the capture or filing step goes. */
  const [cameFromInbox, setCameFromInbox] = useState(false);

  useEffect(() => {
    setView(request);
    setCameFromInbox(request.view === "inbox");
  }, [request]);

  const open = view !== null;
  const frameRef = useRef<HTMLDivElement>(null);
  const closeNow = useCallback(() => {
    setView(null);
    onClose();
  }, [onClose]);
  // On a phone the screen is a sheet of paper over the app: it slides back down before it goes.
  const close = useCallback(() => {
    if (!isMobile || !frameRef.current) return closeNow();
    void settle(frameRef.current, { transform: "translateY(100%)" }, 300).then(closeNow);
  }, [isMobile, closeNow]);
  const toInbox = useCallback(() => {
    if (inboxIsPage) close();
    else setView({ view: "inbox" });
  }, [inboxIsPage, close]);
  const back = useCallback(() => {
    if (cameFromInbox) toInbox();
    else close();
  }, [cameFromInbox, toInbox, close]);

  // Rises from the bottom edge when it opens.
  useLayoutEffect(() => {
    if (!isMobile || !open || !frameRef.current) return;
    place(frameRef.current, { transform: "translateY(100%)" });
    frameRef.current.getBoundingClientRect();
    void settle(frameRef.current, { transform: "translateY(0)" });
  }, [isMobile, open]);

  // Pull the header down to put the screen away; it follows the finger.
  useSwipe(frameRef, {
    axis: "y",
    enabled: isMobile && open,
    accept: (e) => e.target instanceof Element && !!e.target.closest("header"),
    onMove: (d) => place(frameRef.current, { transform: `translateY(${d}px)` }),
    onEnd: (d, v) => {
      const h = frameRef.current?.offsetHeight || window.innerHeight;
      if (shouldCommit(d, h, v)) void settle(frameRef.current, { transform: "translateY(100%)" }, settleMs(h - d, v)).then(closeNow);
      else void settle(frameRef.current, { transform: "translateY(0)" });
    },
  });

  useBackLayer(open, close);
  useBackLayer(open && view?.view !== "inbox" && cameFromInbox, () => setView({ view: "inbox" }));

  useEscapeKey(open, back);

  if (!view) return null;

  const frame = isMobile
    ? "fixed inset-0 z-[55] bg-page flex flex-col pt-safe px-safe shadow-[0_-16px_48px_rgba(0,0,0,0.5)]"
    : "relative w-full max-w-3xl h-[min(86vh,760px)] bg-page border border-rule-2 rounded-2xl shadow-2xl flex flex-col overflow-hidden";

  const body =
    view.view === "inbox" ? (
      <InboxView
        rough={rough}
        files={files}
        isMobile={isMobile}
        onClose={close}
        onNew={() => setView({ view: "capture" })}
        onEdit={(path) => setView({ view: "capture", path })}
        onFile={(path) => setView({ view: "file", path })}
        onOpenNote={(path) => {
          close();
          onOpenNote(path);
        }}
        showToast={showToast}
      />
    ) : view.view === "capture" ? (
      <CaptureView
        key={view.path ?? "new"}
        existing={view.path ? rough.list.find((n) => n.path === view.path) ?? null : null}
        rough={rough}
        isMobile={isMobile}
        onBack={back}
        backIsClose={!cameFromInbox}
        onFile={(path) => setView({ view: "file", path })}
        showToast={showToast}
      />
    ) : (
      <FilingView
        key={view.path}
        note={rough.list.find((n) => n.path === view.path) ?? null}
        rough={rough}
        files={files}
        isMobile={isMobile}
        onBack={toInbox}
        onDone={() => {
          setCameFromInbox(true);
          toInbox();
        }}
        showToast={showToast}
      />
    );

  if (isMobile) {
    return (
      <div ref={frameRef} className={frame} role="dialog" aria-modal="true" aria-label="Rough notes">
        {body}
      </div>
    );
  }
  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label="Rough notes">
      <button type="button" aria-label="Close" onClick={close} className="absolute inset-0 bg-black/60 cursor-default" />
      <div className={frame}>{body}</div>
    </div>
  );
};

// ---------------------------------------------------------------------------

const Header: FC<{
  title: string;
  subtitle?: string;
  onBack: () => void;
  backIsClose?: boolean;
  isMobile: boolean;
  children?: React.ReactNode;
}> = ({ title, subtitle, onBack, backIsClose, isMobile, children }) => (
  <header className={`shrink-0 flex items-center gap-2 border-b border-rule ${isMobile ? "h-14 px-2" : "h-14 px-4"}`}>
    <button
      type="button"
      onClick={onBack}
      aria-label={backIsClose ? "Close" : "Back"}
      className="w-10 h-10 rounded-lg flex items-center justify-center text-soft hover:text-white hover:bg-rule active:bg-rule-2"
    >
      {backIsClose ? <X className="w-5 h-5" /> : <ArrowLeft className="w-5 h-5" />}
    </button>
    <div className="flex-1 min-w-0">
      <h2 className="font-headline text-[16px] font-semibold text-ink-hi truncate">{title}</h2>
      {subtitle && <p className="text-[12px] text-soft truncate">{subtitle}</p>}
    </div>
    {children}
  </header>
);

const button =
  "h-9 px-3 rounded-lg text-[13px] font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";
const primary = `${button} bg-sky-500 text-on-accent hover:bg-sky-400 active:bg-sky-400`;
const secondary = `${button} bg-rule text-ink hover:bg-rule-2 border border-rule-2`;

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

const InboxView: FC<{
  rough: RoughNotes;
  files: VaultEntry[];
  isMobile: boolean;
  onClose: () => void;
  onNew: () => void;
  onEdit: (path: string) => void;
  onFile: (path: string) => void;
  onOpenNote: (path: string) => void;
  showToast: ShowToast;
  /** Shown as a tab of the phone layout (InboxPage): a page header like Home's and Notes', no close. */
  asTab?: boolean;
}> = ({ rough, files, isMobile, onClose, onNew, onEdit, onFile, onOpenNote, showToast, asTab }) => {
  const { io } = rough;
  const pending = rough.list.filter((n) => n.status === "pending");
  const filed = rough.list.filter((n) => n.status === "filed");
  const existing = useMemo(() => new Set(files.filter((f) => !f.is_directory).map((f) => f.path)), [files]);
  const [busy, setBusy] = useState<string | null>(null);

  const undo = async (note: RoughNote) => {
    setBusy(note.path);
    try {
      const { note: back, skipped } = await rough.change(async () => {
        const result = await undoFiling(note, io);
        await io.write(note.path, serializeRoughNote(result.note));
        return result;
      });
      await rough.refresh();
      showToast(
        skipped.length
          ? `Back in the inbox. ${skipped.map(linkNameOf).join(", ")} changed since, so it was left as it is.`
          : `Filing undone: "${previewOf(back.body)}" is back in the inbox.`,
        skipped.length ? "info" : "success"
      );
    } catch (err) {
      showToast(`Couldn't undo: ${errorText(err)}`, "error");
    } finally {
      setBusy(null);
    }
  };

  const discard = async (note: RoughNote) => {
    setBusy(note.path);
    try {
      await io.remove(note.path);
      await rough.refresh();
    } catch (err) {
      showToast(`Couldn't remove it: ${errorText(err)}`, "error");
    } finally {
      setBusy(null);
    }
  };

  const subtitle = `Rough notes in ${rough.workspace || "this device"} · kept on this device only`;
  const newButton = (
    <button type="button" onClick={onNew} className={primary}>
      <Plus className="w-4 h-4" />
      Rough note
    </button>
  );
  return (
    <>
      {asTab ? (
        <header className="pt-safe shrink-0">
          <div className="h-12 landscape:h-3" />
          <div className="px-4 pb-3 landscape:pb-2 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-headline text-[28px] landscape:text-[22px] leading-tight font-semibold text-ink-hi">Inbox</h1>
              <p className="text-[13px] text-soft mt-0.5 line-clamp-2 landscape:line-clamp-1">{subtitle}</p>
            </div>
            <div className="shrink-0">{newButton}</div>
          </div>
        </header>
      ) : (
        <Header title="Inbox" subtitle={subtitle} onBack={onClose} backIsClose isMobile={isMobile}>
          {newButton}
        </Header>
      )}
      <div className={`flex-1 overflow-y-auto overscroll-contain space-y-6 ${asTab ? "px-4 pt-1 pb-8" : "p-4"}`}>
        <section>
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-soft mb-2">
            To file <span className="text-muted">({pending.length})</span>
          </h3>
          {pending.length === 0 ? (
            <div className="rounded-xl border border-dashed border-rule-2 p-6 text-center">
              <Inbox className="w-7 h-7 mx-auto text-muted" />
              <p className="mt-2 text-[14px] text-soft">Nothing to file. Jot something down with “Rough note”.</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {pending.map((note) => (
                <li key={note.path} className="rounded-xl bg-leaf border border-rule flex items-center gap-2 pr-2">
                  <button
                    type="button"
                    onClick={() => onEdit(note.path)}
                    className="flex-1 min-w-0 text-left px-4 py-3 cursor-pointer"
                  >
                    <p className="text-[14px] text-ink truncate">{previewOf(note.body)}</p>
                    <p className="text-[12px] text-muted mt-0.5">{timeAgo(Date.parse(note.created))}</p>
                  </button>
                  <button type="button" onClick={() => onFile(note.path)} className={secondary}>
                    <CornerDownRight className="w-4 h-4 text-sky-400" />
                    File
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {filed.length > 0 && (
          <section>
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-soft mb-1">Filed — waiting to sync</h3>
            <p className="text-[12px] text-muted mb-2">Each one is removed once a sync has uploaded the notes it changed. Until then it can be undone.</p>
            <ul className="space-y-2">
              {filed.map((note) => {
                const missing = missingTargets(note, existing);
                const flagged = note.flag === "missing" || missing.length > 0;
                const target = note.target ?? note.changed[0] ?? "";
                return (
                  <li key={note.path} className={`rounded-xl bg-leaf border px-4 py-3 ${flagged ? "border-amber-500/40" : "border-rule"}`}>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-[14px] text-ink-2 truncate">{previewOf(note.body)}</p>
                        <button
                          type="button"
                          disabled={missing.includes(target)}
                          onClick={() => onOpenNote(target)}
                          className="mt-0.5 text-[12px] text-sky-400 hover:underline disabled:text-muted disabled:no-underline truncate max-w-full text-left cursor-pointer"
                        >
                          {note.action === "append" ? "Appended to" : note.action === "link" ? "Linked under" : "Filed as"} {linkNameOf(target)}
                        </button>
                      </div>
                      {flagged && (
                        <button type="button" disabled={busy === note.path} onClick={() => discard(note)} className={secondary} title="Remove this rough note from the inbox">
                          <Trash2 className="w-4 h-4" />
                          {isMobile ? null : "Remove"}
                        </button>
                      )}
                      <button type="button" disabled={busy === note.path} onClick={() => undo(note)} className={secondary}>
                        {busy === note.path ? <Loader2 className="w-4 h-4 animate-spin" /> : <Undo2 className="w-4 h-4" />}
                        Undo
                      </button>
                    </div>
                    {flagged && (
                      <p className="mt-2 text-[12px] text-amber-300 flex gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          {(missing.length ? missing : note.changed).map(linkNameOf).join(", ")} was renamed or deleted before it was synced, so
                          this rough note is kept here to be safe.
                        </span>
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </>
  );
};

/**
 * The inbox as a tab of the phone layout (MobileShell's third tab): the dock stays below it and a
 * swipe moves between it and the other tabs. Writing, editing and filing a rough note still open
 * RoughNotesScreen over the app, and come back here.
 */
export const InboxPage: FC<{
  rough: RoughNotes;
  files: VaultEntry[];
  onNew: () => void;
  onEdit: (path: string) => void;
  onFile: (path: string) => void;
  onOpenNote: (path: string) => void;
  showToast: ShowToast;
}> = (props) => <InboxView {...props} isMobile asTab onClose={() => {}} />;

// ---------------------------------------------------------------------------
// Capture: a blank page, saved as you type
// ---------------------------------------------------------------------------

const CaptureView: FC<{
  existing: RoughNote | null;
  rough: RoughNotes;
  isMobile: boolean;
  onBack: () => void;
  backIsClose: boolean;
  onFile: (path: string) => void;
  showToast: ShowToast;
}> = ({ existing, rough, isMobile, onBack, backIsClose, onFile, showToast }) => {
  const { io, workspace, refresh } = rough;
  const [text, setText] = useState(existing?.body ?? "");
  const noteRef = useRef<RoughNote | null>(existing);
  const textRef = useRef(text);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef<Promise<void>>(Promise.resolve());

  /** Writes what's typed. The file is made with the first word, so an untouched page leaves nothing. */
  const save = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const body = textRef.current;
    savingRef.current = savingRef.current.then(async () => {
      if (!noteRef.current) {
        if (!body.trim()) return;
        noteRef.current = newRoughNote(workspace, new Date(), body);
      }
      if (noteRef.current.body === body && existing === noteRef.current) return;
      noteRef.current = { ...noteRef.current, body };
      try {
        await io.write(noteRef.current.path, serializeRoughNote(noteRef.current));
      } catch (err) {
        showToast(`Couldn't save the rough note: ${errorText(err)}`, "error");
      }
    });
    return savingRef.current;
  }, [existing, io, showToast, workspace]);

  // Leaving saves what's left; a rough note emptied out is removed.
  const finish = useCallback(async () => {
    await save();
    const note = noteRef.current;
    if (note && !textRef.current.trim()) {
      await io.remove(note.path).catch(() => {});
      noteRef.current = null;
    }
    await refresh();
  }, [io, refresh, save]);

  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => () => void finishRef.current(), []);

  const onChange = (value: string) => {
    setText(value);
    textRef.current = value;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void save(), SAVE_DELAY_MS);
  };

  const fileIt = async () => {
    await save();
    await refresh();
    if (noteRef.current) onFile(noteRef.current.path);
  };

  const remove = async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    textRef.current = "";
    await savingRef.current;
    if (noteRef.current) await io.remove(noteRef.current.path).catch(() => {});
    noteRef.current = null;
    await refresh();
    onBack();
  };

  return (
    <>
      <Header
        title="Rough note"
        subtitle={existing ? `Captured ${timeAgo(Date.parse(existing.created))}` : "Saved on this device as you type"}
        onBack={onBack}
        backIsClose={backIsClose}
        isMobile={isMobile}
      >
        <button type="button" onClick={() => void remove()} aria-label="Delete rough note" title="Delete" className={`${secondary} px-2`}>
          <Trash2 className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => void fileIt()} disabled={!text.trim()} className={primary}>
          <CornerDownRight className="w-4 h-4" />
          File
        </button>
      </Header>
      {/* The writing itself sits on the warm note page (m-paper, phone layout only). */}
      <div className="m-paper relative flex-1 min-h-0 flex">
        <textarea
          autoFocus
          value={text}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Just type…"
          spellCheck
          autoCapitalize="sentences"
          aria-label="Rough note"
          className="flex-1 w-full resize-none bg-transparent outline-none px-5 py-4 text-[16px] leading-relaxed text-ink placeholder:text-faint select-text"
        />
      </div>
      {isMobile && <div className="pb-safe shrink-0" />}
    </>
  );
};

// ---------------------------------------------------------------------------
// Filing
// ---------------------------------------------------------------------------

/** Whether a rough note is added to the end of the chosen note, or becomes a note linked from it. */
const ModeSwitch: FC<{ mode: FilingMode; automatic: FilingMode; onChange: (mode: FilingMode) => void }> = ({ mode, automatic, onChange }) => (
  <div role="radiogroup" aria-label="How to file it" className="flex rounded-lg bg-leaf border border-rule-2 p-0.5 text-[12px]">
    {(["append", "link"] as const).map((m) => (
      <button
        key={m}
        type="button"
        role="radio"
        aria-checked={mode === m}
        onClick={() => onChange(m)}
        title={m === automatic ? "Chosen for this rough note by its size" : undefined}
        className={`px-2.5 h-7 rounded-md cursor-pointer ${mode === m ? "bg-sky-500/20 text-sky-300" : "text-soft hover:text-white"}`}
      >
        {m === "append" ? "Append" : "Link"}
        {m === automatic ? " (auto)" : ""}
      </button>
    ))}
  </div>
);

const FilingView: FC<{
  note: RoughNote | null;
  rough: RoughNotes;
  files: VaultEntry[];
  isMobile: boolean;
  onBack: () => void;
  onDone: () => void;
  showToast: ShowToast;
}> = ({ note, rough, files, isMobile, onBack, onDone, showToast }) => {
  const { io, suggest } = rough;
  const formatted = useMemo(() => formatRoughContent(note?.body ?? ""), [note?.body]);
  const [title, setTitle] = useState(() => titleFromFirstLine(note?.body ?? ""));
  const [folder, setFolder] = useState("");
  const automatic = useMemo(() => defaultAction(formatted), [formatted]);
  const [mode, setMode] = useState<FilingMode>(automatic);
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [search, setSearch] = useState("");

  const folders = useMemo(
    () => files.filter((f) => f.is_directory).map((f) => f.path).sort(),
    [files]
  );
  const allPaths = useMemo(() => files.map((f) => f.path), [files]);
  /** Any Markdown note can be chosen by name, as well as from the suggestions. */
  const picked = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return files
      .filter((f) => !f.is_directory && isNote(f.path) && f.path.toLowerCase().includes(q))
      .sort((a, b) => linkNameOf(a.path).length - linkNameOf(b.path).length || a.path.localeCompare(b.path))
      .slice(0, 6)
      .map((f): Suggestion => ({ path: f.path, score: 0, weak: false, trail: [...folderOf(f.path).split("/").filter(Boolean), linkNameOf(f.path)] }));
  }, [files, search]);

  useEffect(() => {
    if (!suggest || !note) return;
    let cancelled = false;
    setSuggestions(null);
    setSuggestError(null);
    suggest(note.body, (p) => !cancelled && setProgress(p))
      .then((r) => !cancelled && setSuggestions(r))
      .catch((err) => !cancelled && setSuggestError(errorText(err)));
    return () => {
      cancelled = true;
    };
    // Suggestions are for the rough note as it was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.path]);

  if (!note) {
    return (
      <>
        <Header title="File rough note" onBack={onBack} isMobile={isMobile} />
        <p className="p-6 text-[14px] text-soft">This rough note isn't in the inbox any more.</p>
      </>
    );
  }

  const file = async (choice: FilingChoice) => {
    setBusy(true);
    try {
      const filed = await rough.change(async () => {
        const result = await fileRoughNote(note, choice, io, allPaths, new Date());
        await io.write(note.path, serializeRoughNote(result));
        return result;
      });
      rough.remember(note.body, choice);
      await rough.refresh();
      const name = linkNameOf(filed.target ?? "");
      showToast(
        choice.action === "append" ? `Appended to ${name}.` : choice.action === "link" ? `Filed as ${linkNameOf(filed.changed[0])}, linked under ${name}.` : `Filed as ${name}.`,
        "success"
      );
      onDone();
    } catch (err) {
      showToast(`Couldn't file it: ${errorText(err)}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const fileUnder = (path: string) => file(mode === "append" ? { action: "append", target: path } : { action: "link", parent: path, title });

  const list = suggestions ?? [];
  const allWeak = !suggest || (suggestions !== null && list.every((s) => s.weak));
  const titleOk = title.trim().length > 0;

  return (
    <>
      <Header title="File rough note" subtitle="Choose where it goes" onBack={onBack} isMobile={isMobile} />
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-5">
        <section>
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-soft mb-2">Content</h3>
          <pre className="rounded-xl bg-leaf border border-rule px-4 py-3 text-[13px] leading-relaxed text-ink-2 whitespace-pre-wrap font-sans max-h-40 overflow-y-auto select-text">
            {formatted || " "}
          </pre>
        </section>

        <label className="block">
          <span className="text-[12px] font-semibold uppercase tracking-wide text-soft">Title</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-2 w-full h-10 rounded-lg bg-page border border-rule-2 focus:border-sky-500 outline-none px-3 text-[14px] text-ink-hi select-text"
          />
          <span className="text-[11px] text-muted">Used for a new note; a name already taken gets a number.</span>
        </label>

        {suggest && (
          <section>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-[12px] font-semibold uppercase tracking-wide text-soft flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                Suggested notes
              </h3>
              <ModeSwitch mode={mode} automatic={automatic} onChange={setMode} />
            </div>
            {suggestError ? (
              <p className="text-[13px] text-amber-300">Suggestions aren't available: {suggestError}</p>
            ) : suggestions === null ? (
              <p className="text-[13px] text-soft flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                {progress && progress.total > 0
                  ? `Reading your notes for suggestions: ${progress.done} of ${progress.total}…`
                  : "Finding where it belongs…"}
              </p>
            ) : (
              <>
                {list.length === 0 ? (
                  <p className="text-[13px] text-soft">No notes to suggest yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {list.map((s) => (
                      <SuggestionRow key={s.path} s={s} mode={mode} busy={busy} titleOk={titleOk} onPick={() => void fileUnder(s.path)} />
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        )}

        <section>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-soft">{suggest ? "Or choose a note" : "Add to a note"}</h3>
            {!suggest && <ModeSwitch mode={mode} automatic={automatic} onChange={setMode} />}
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes by name…"
            aria-label="Search notes by name"
            className="w-full h-10 rounded-lg bg-page border border-rule-2 focus:border-sky-500 outline-none px-3 text-[14px] text-ink-hi select-text"
          />
          {picked.length > 0 && (
            <ul className="space-y-2 mt-2">
              {picked.map((s) => (
                <SuggestionRow key={s.path} s={s} mode={mode} busy={busy} titleOk={titleOk} onPick={() => void fileUnder(s.path)} />
              ))}
            </ul>
          )}
        </section>

        <section className={`rounded-xl border p-4 ${allWeak ? "border-sky-500/60 bg-sky-500/5" : "border-rule bg-leaf"}`}>
          <h3 className="text-[14px] font-semibold text-ink-hi flex items-center gap-2">
            <FilePlus2 className="w-4 h-4 text-sky-400" />
            New standalone note
          </h3>
          <p className="text-[12px] text-soft mt-1">A note of its own, not under any other note.</p>
          <div className={`mt-3 flex gap-2 ${isMobile ? "flex-col" : "items-center"}`}>
            <label className="flex-1 flex items-center gap-2 h-10 rounded-lg bg-page border border-rule-2 px-3">
              <Folder className="w-4 h-4 text-amber-400 shrink-0" />
              <select
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
                aria-label="Folder"
                className="flex-1 min-w-0 bg-transparent outline-none text-[14px] text-ink cursor-pointer"
              >
                <option value="">Top of the notes folder</option>
                {folders.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy || !titleOk}
              onClick={() => file({ action: "standalone", folder, title })}
              className={allWeak ? primary : secondary}
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FilePlus2 className="w-4 h-4" />}
              Create note
            </button>
          </div>
        </section>
      </div>
    </>
  );
};

const SuggestionRow: FC<{ s: Suggestion; mode: "append" | "link"; busy: boolean; titleOk: boolean; onPick: () => void }> = ({
  s,
  mode,
  busy,
  titleOk,
  onPick,
}) => (
  <li className="rounded-xl bg-leaf border border-rule px-4 py-3 flex items-center gap-3">
    <div className="flex-1 min-w-0">
      <p className="text-[14px] text-ink truncate">{linkNameOf(s.path)}</p>
      <p className="text-[12px] text-muted truncate">
        {s.trail.join(" › ")}
        {s.weak && <span className="ml-2 px-1.5 py-px rounded bg-rule text-soft">weak match</span>}
      </p>
    </div>
    <button type="button" disabled={busy || (mode === "link" && !titleOk)} onClick={onPick} className={secondary}>
      {mode === "append" ? <PenLine className="w-4 h-4 text-sky-400" /> : <Link2 className="w-4 h-4 text-sky-400" />}
      <span className="truncate max-w-[14rem]">
        {mode === "append" ? "Append to" : "Link under"} <em className="not-italic font-semibold">{linkNameOf(s.path)}</em>
      </span>
    </button>
  </li>
);
