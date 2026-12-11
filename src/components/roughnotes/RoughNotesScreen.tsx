import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import type { VaultEntry } from "../../types/noetic";
import { useBackLayer } from "../../utils/backNavigation";
import {
  defaultAction,
  fileRoughNote,
  formatRoughContent,
  missingTargets,
  newRoughNote,
  noteNameOf,
  previewOf,
  serializeRoughNote,
  titleFromFirstLine,
  undoFiling,
} from "../../utils/roughNotes";
import type { FilingChoice, FilingIO, RoughNote } from "../../utils/roughNotes";
import type { Suggestion, SuggestionResult } from "../../utils/roughSuggestions";

export type RoughNotesRequest = { view: "inbox" } | { view: "capture"; path?: string } | { view: "file"; path: string };

interface RoughNotesScreenProps {
  /** What to show; a new object each time the screen is asked to open. */
  request: RoughNotesRequest | null;
  workspace: string;
  notes: RoughNote[];
  /** Every entry in the notes folder (for free names, folders and missing targets). */
  files: VaultEntry[];
  isMobile: boolean;
  io: FilingIO;
  onClose: () => void;
  /** Runs a change to notes on disk: pending typing is saved first and everything refreshed after. */
  runChange: <T>(change: () => Promise<T>) => Promise<T>;
  /** Re-reads the inbox. */
  onInboxChanged: () => Promise<void>;
  onOpenNote: (path: string) => void;
  showToast: (text: string, type?: "success" | "error" | "info") => void;
  /** Suggests notes for a rough note, reporting index progress meanwhile; missing where suggestions aren't available. */
  suggest?: (text: string, onProgress: (p: { done: number; total: number }) => void) => Promise<SuggestionResult>;
  /** Remembers which note a rough note was filed into, so later suggestions can learn from it. */
  onFiled?: (text: string, choice: FilingChoice) => void;
}

const SAVE_DELAY_MS = 400;

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!then) return "";
  const minutes = Math.round((Date.now() - then) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(iso).toLocaleDateString();
}

export const RoughNotesScreen: FC<RoughNotesScreenProps> = ({
  request,
  workspace,
  notes,
  files,
  isMobile,
  io,
  onClose,
  runChange,
  onInboxChanged,
  onOpenNote,
  showToast,
  suggest,
  onFiled,
}) => {
  const [view, setView] = useState<RoughNotesRequest | null>(null);
  /** Where Back from the capture or filing step goes. */
  const [cameFromInbox, setCameFromInbox] = useState(false);

  useEffect(() => {
    if (!request) return;
    setView(request);
    setCameFromInbox(request.view === "inbox");
  }, [request]);

  const open = view !== null;
  const close = useCallback(() => {
    setView(null);
    onClose();
  }, [onClose]);
  const back = useCallback(() => {
    if (cameFromInbox) setView({ view: "inbox" });
    else close();
  }, [cameFromInbox, close]);

  useBackLayer(open, close);
  useBackLayer(open && view?.view !== "inbox" && cameFromInbox, () => setView({ view: "inbox" }));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, back]);

  if (!view) return null;

  const frame = isMobile
    ? "fixed inset-0 z-[55] bg-[#0d1117] flex flex-col pt-safe"
    : "relative w-full max-w-3xl h-[min(86vh,760px)] bg-[#0d1117] border border-[#30363d] rounded-2xl shadow-2xl flex flex-col overflow-hidden";

  const body =
    view.view === "inbox" ? (
      <InboxView
        notes={notes}
        files={files}
        workspace={workspace}
        io={io}
        isMobile={isMobile}
        runChange={runChange}
        onInboxChanged={onInboxChanged}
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
        existing={view.path ? notes.find((n) => n.path === view.path) ?? null : null}
        workspace={workspace}
        io={io}
        isMobile={isMobile}
        onInboxChanged={onInboxChanged}
        onBack={back}
        backIsClose={!cameFromInbox}
        onFile={(path) => setView({ view: "file", path })}
        showToast={showToast}
      />
    ) : (
      <FilingView
        key={view.path}
        note={notes.find((n) => n.path === view.path) ?? null}
        files={files}
        io={io}
        isMobile={isMobile}
        runChange={runChange}
        onInboxChanged={onInboxChanged}
        onBack={() => setView({ view: "inbox" })}
        onDone={() => {
          setCameFromInbox(true);
          setView({ view: "inbox" });
        }}
        showToast={showToast}
        suggest={suggest}
        onFiled={onFiled}
      />
    );

  if (isMobile) {
    return (
      <div className={frame} role="dialog" aria-modal="true" aria-label="Rough notes">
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
  <header className={`shrink-0 flex items-center gap-2 border-b border-[#21262d] ${isMobile ? "h-14 px-2" : "h-14 px-4"}`}>
    <button
      type="button"
      onClick={onBack}
      aria-label={backIsClose ? "Close" : "Back"}
      className="w-10 h-10 rounded-lg flex items-center justify-center text-[#8b949e] hover:text-white hover:bg-[#21262d] active:bg-[#30363d]"
    >
      {backIsClose ? <X className="w-5 h-5" /> : <ArrowLeft className="w-5 h-5" />}
    </button>
    <div className="flex-1 min-w-0">
      <h2 className="font-headline text-[16px] font-semibold text-[#f0f6fc] truncate">{title}</h2>
      {subtitle && <p className="text-[12px] text-[#8b949e] truncate">{subtitle}</p>}
    </div>
    {children}
  </header>
);

const button =
  "h-9 px-3 rounded-lg text-[13px] font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";
const primary = `${button} bg-sky-500 text-[#04121d] hover:bg-sky-400 active:bg-sky-400`;
const secondary = `${button} bg-[#21262d] text-[#e6edf3] hover:bg-[#30363d] border border-[#30363d]`;

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

const InboxView: FC<{
  notes: RoughNote[];
  files: VaultEntry[];
  workspace: string;
  io: FilingIO;
  isMobile: boolean;
  runChange: RoughNotesScreenProps["runChange"];
  onInboxChanged: () => Promise<void>;
  onClose: () => void;
  onNew: () => void;
  onEdit: (path: string) => void;
  onFile: (path: string) => void;
  onOpenNote: (path: string) => void;
  showToast: RoughNotesScreenProps["showToast"];
}> = ({ notes, files, workspace, io, isMobile, runChange, onInboxChanged, onClose, onNew, onEdit, onFile, onOpenNote, showToast }) => {
  const pending = notes.filter((n) => n.status === "pending");
  const filed = notes.filter((n) => n.status === "filed");
  const existing = useMemo(() => new Set(files.filter((f) => !f.is_directory).map((f) => f.path)), [files]);
  const [busy, setBusy] = useState<string | null>(null);

  const undo = async (note: RoughNote) => {
    setBusy(note.path);
    try {
      const { note: back, skipped } = await runChange(async () => {
        const result = await undoFiling(note, io);
        await io.write(note.path, serializeRoughNote(result.note));
        return result;
      });
      await onInboxChanged();
      showToast(
        skipped.length
          ? `Back in the inbox. ${skipped.map(noteNameOf).join(", ")} changed since, so it was left as it is.`
          : `Filing undone: "${previewOf(back.body)}" is back in the inbox.`,
        skipped.length ? "info" : "success"
      );
    } catch (err) {
      showToast(`Couldn't undo: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setBusy(null);
    }
  };

  const discard = async (note: RoughNote) => {
    setBusy(note.path);
    try {
      await io.remove(note.path);
      await onInboxChanged();
    } catch (err) {
      showToast(`Couldn't remove it: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Header title="Inbox" subtitle={`Rough notes in ${workspace || "this device"} · kept on this device only`} onBack={onClose} backIsClose isMobile={isMobile}>
        <button type="button" onClick={onNew} className={primary}>
          <Plus className="w-4 h-4" />
          Rough note
        </button>
      </Header>
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-6">
        <section>
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#8b949e] mb-2">
            To file <span className="text-[#6e7681]">({pending.length})</span>
          </h3>
          {pending.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#30363d] p-6 text-center">
              <Inbox className="w-7 h-7 mx-auto text-[#6e7681]" />
              <p className="mt-2 text-[14px] text-[#8b949e]">Nothing to file. Jot something down with “Rough note”.</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {pending.map((note) => (
                <li key={note.path} className="rounded-xl bg-[#161b22] border border-[#21262d] flex items-center gap-2 pr-2">
                  <button
                    type="button"
                    onClick={() => onEdit(note.path)}
                    className="flex-1 min-w-0 text-left px-4 py-3 cursor-pointer"
                  >
                    <p className="text-[14px] text-[#e6edf3] truncate">{previewOf(note.body)}</p>
                    <p className="text-[12px] text-[#6e7681] mt-0.5">{relativeTime(note.created)}</p>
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
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#8b949e] mb-1">Filed — waiting to sync</h3>
            <p className="text-[12px] text-[#6e7681] mb-2">Each one is removed once a sync has uploaded the notes it changed. Until then it can be undone.</p>
            <ul className="space-y-2">
              {filed.map((note) => {
                const missing = missingTargets(note, existing);
                const flagged = note.flag === "missing" || missing.length > 0;
                const target = note.target ?? note.changed[0] ?? "";
                return (
                  <li key={note.path} className={`rounded-xl bg-[#161b22] border px-4 py-3 ${flagged ? "border-amber-500/40" : "border-[#21262d]"}`}>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-[14px] text-[#c9d1d9] truncate">{previewOf(note.body)}</p>
                        <button
                          type="button"
                          disabled={missing.includes(target)}
                          onClick={() => onOpenNote(target)}
                          className="mt-0.5 text-[12px] text-sky-400 hover:underline disabled:text-[#6e7681] disabled:no-underline truncate max-w-full text-left cursor-pointer"
                        >
                          {note.action === "append" ? "Appended to" : note.action === "link" ? "Linked under" : "Filed as"} {noteNameOf(target)}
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
                          {(missing.length ? missing : note.changed).map(noteNameOf).join(", ")} was renamed or deleted before it was synced, so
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

// ---------------------------------------------------------------------------
// Capture: a blank page, saved as you type
// ---------------------------------------------------------------------------

const CaptureView: FC<{
  existing: RoughNote | null;
  workspace: string;
  io: FilingIO;
  isMobile: boolean;
  onInboxChanged: () => Promise<void>;
  onBack: () => void;
  backIsClose: boolean;
  onFile: (path: string) => void;
  showToast: RoughNotesScreenProps["showToast"];
}> = ({ existing, workspace, io, isMobile, onInboxChanged, onBack, backIsClose, onFile, showToast }) => {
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
        showToast(`Couldn't save the rough note: ${err instanceof Error ? err.message : String(err)}`, "error");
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
    await onInboxChanged();
  }, [io, onInboxChanged, save]);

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
    await onInboxChanged();
    if (noteRef.current) onFile(noteRef.current.path);
  };

  const remove = async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    textRef.current = "";
    await savingRef.current;
    if (noteRef.current) await io.remove(noteRef.current.path).catch(() => {});
    noteRef.current = null;
    await onInboxChanged();
    onBack();
  };

  return (
    <>
      <Header
        title="Rough note"
        subtitle={existing ? `Captured ${relativeTime(existing.created)}` : "Saved on this device as you type"}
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
      <textarea
        autoFocus
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Just type…"
        spellCheck
        autoCapitalize="sentences"
        aria-label="Rough note"
        className="flex-1 w-full resize-none bg-transparent outline-none px-5 py-4 text-[16px] leading-relaxed text-[#e6edf3] placeholder:text-[#484f58] select-text"
      />
      {isMobile && <div className="pb-safe shrink-0" />}
    </>
  );
};

// ---------------------------------------------------------------------------
// Filing
// ---------------------------------------------------------------------------

const FilingView: FC<{
  note: RoughNote | null;
  files: VaultEntry[];
  io: FilingIO;
  isMobile: boolean;
  runChange: RoughNotesScreenProps["runChange"];
  onInboxChanged: () => Promise<void>;
  onBack: () => void;
  onDone: () => void;
  showToast: RoughNotesScreenProps["showToast"];
  suggest?: RoughNotesScreenProps["suggest"];
  onFiled?: RoughNotesScreenProps["onFiled"];
}> = ({ note, files, io, isMobile, runChange, onInboxChanged, onBack, onDone, showToast, suggest, onFiled }) => {
  const formatted = useMemo(() => formatRoughContent(note?.body ?? ""), [note?.body]);
  const [title, setTitle] = useState(() => titleFromFirstLine(note?.body ?? ""));
  const [folder, setFolder] = useState("");
  const automatic = useMemo(() => defaultAction(formatted), [formatted]);
  const [mode, setMode] = useState<"append" | "link">(automatic);
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<SuggestionResult | null>(null);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [search, setSearch] = useState("");

  const folders = useMemo(
    () => files.filter((f) => f.is_directory && f.path.toLowerCase() !== "assets" && !f.path.toLowerCase().startsWith("assets/")).map((f) => f.path).sort(),
    [files]
  );
  const allPaths = useMemo(() => files.map((f) => f.path), [files]);
  /** Any Markdown note can be chosen by name, as well as from the suggestions. */
  const picked = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return files
      .filter((f) => !f.is_directory && f.path.toLowerCase().endsWith(".md") && f.path.toLowerCase().includes(q))
      .sort((a, b) => noteNameOf(a.path).length - noteNameOf(b.path).length || a.path.localeCompare(b.path))
      .slice(0, 6)
      .map((f): Suggestion => ({ path: f.path, score: 0, weak: false, trail: f.path.replace(/\.md$/i, "").split("/") }));
  }, [files, search]);

  useEffect(() => {
    if (!suggest || !note) return;
    let cancelled = false;
    setSuggestions(null);
    setSuggestError(null);
    suggest(note.body, (p) => !cancelled && setProgress(p))
      .then((r) => !cancelled && setSuggestions(r))
      .catch((err) => !cancelled && setSuggestError(err instanceof Error ? err.message : String(err)));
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
        <p className="p-6 text-[14px] text-[#8b949e]">This rough note isn't in the inbox any more.</p>
      </>
    );
  }

  const file = async (choice: FilingChoice) => {
    setBusy(true);
    try {
      const filed = await runChange(async () => {
        const result = await fileRoughNote(note, choice, io, allPaths, new Date());
        await io.write(note.path, serializeRoughNote(result));
        return result;
      });
      onFiled?.(note.body, choice);
      await onInboxChanged();
      const name = noteNameOf(filed.target ?? "");
      showToast(
        choice.action === "append" ? `Appended to ${name}.` : choice.action === "link" ? `Filed as ${noteNameOf(filed.changed[0])}, linked under ${name}.` : `Filed as ${name}.`,
        "success"
      );
      onDone();
    } catch (err) {
      showToast(`Couldn't file it: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const list = suggestions?.suggestions ?? [];
  const allWeak = !suggest || (suggestions !== null && list.every((s) => s.weak));
  const titleOk = title.trim().length > 0;

  return (
    <>
      <Header title="File rough note" subtitle="Choose where it goes" onBack={onBack} isMobile={isMobile} />
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-5">
        <section>
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#8b949e] mb-2">Content</h3>
          <pre className="rounded-xl bg-[#161b22] border border-[#21262d] px-4 py-3 text-[13px] leading-relaxed text-[#c9d1d9] whitespace-pre-wrap font-sans max-h-40 overflow-y-auto select-text">
            {formatted || " "}
          </pre>
        </section>

        <label className="block">
          <span className="text-[12px] font-semibold uppercase tracking-wide text-[#8b949e]">Title</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-2 w-full h-10 rounded-lg bg-[#0d1117] border border-[#30363d] focus:border-sky-500 outline-none px-3 text-[14px] text-[#f0f6fc] select-text"
          />
          <span className="text-[11px] text-[#6e7681]">Used for a new note; a name already taken gets a number.</span>
        </label>

        {suggest && (
          <section>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#8b949e] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                Suggested notes
              </h3>
              <div role="radiogroup" aria-label="How to file it" className="flex rounded-lg bg-[#161b22] border border-[#30363d] p-0.5 text-[12px]">
                {(["append", "link"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => setMode(m)}
                    title={m === automatic ? "Chosen for this rough note by its size" : undefined}
                    className={`px-2.5 h-7 rounded-md cursor-pointer ${mode === m ? "bg-sky-500/20 text-sky-300" : "text-[#8b949e] hover:text-white"}`}
                  >
                    {m === "append" ? "Append" : "Link"}
                    {m === automatic ? " (auto)" : ""}
                  </button>
                ))}
              </div>
            </div>
            {suggestError ? (
              <p className="text-[13px] text-amber-300">Suggestions aren't available: {suggestError}</p>
            ) : suggestions === null ? (
              <p className="text-[13px] text-[#8b949e] flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                {progress && progress.total > 0
                  ? `Reading your notes for suggestions: ${progress.done} of ${progress.total}…`
                  : "Finding where it belongs…"}
              </p>
            ) : (
              <>
                {list.length === 0 ? (
                  <p className="text-[13px] text-[#8b949e]">No notes to suggest yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {list.map((s) => (
                      <SuggestionRow key={s.path} s={s} mode={mode} busy={busy} titleOk={titleOk} onPick={() =>
                        file(mode === "append" ? { action: "append", target: s.path } : { action: "link", parent: s.path, title })
                      } />
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        )}

        <section>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#8b949e]">{suggest ? "Or choose a note" : "Add to a note"}</h3>
            {!suggest && (
              <div role="radiogroup" aria-label="How to file it" className="flex rounded-lg bg-[#161b22] border border-[#30363d] p-0.5 text-[12px]">
                {(["append", "link"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => setMode(m)}
                    className={`px-2.5 h-7 rounded-md cursor-pointer ${mode === m ? "bg-sky-500/20 text-sky-300" : "text-[#8b949e] hover:text-white"}`}
                  >
                    {m === "append" ? "Append" : "Link"}
                    {m === automatic ? " (auto)" : ""}
                  </button>
                ))}
              </div>
            )}
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes by name…"
            aria-label="Search notes by name"
            className="w-full h-10 rounded-lg bg-[#0d1117] border border-[#30363d] focus:border-sky-500 outline-none px-3 text-[14px] text-[#f0f6fc] select-text"
          />
          {picked.length > 0 && (
            <ul className="space-y-2 mt-2">
              {picked.map((s) => (
                <SuggestionRow key={s.path} s={s} mode={mode} busy={busy} titleOk={titleOk} onPick={() =>
                  file(mode === "append" ? { action: "append", target: s.path } : { action: "link", parent: s.path, title })
                } />
              ))}
            </ul>
          )}
        </section>

        <section className={`rounded-xl border p-4 ${allWeak ? "border-sky-500/60 bg-sky-500/5" : "border-[#21262d] bg-[#161b22]"}`}>
          <h3 className="text-[14px] font-semibold text-[#f0f6fc] flex items-center gap-2">
            <FilePlus2 className="w-4 h-4 text-sky-400" />
            New standalone note
          </h3>
          <p className="text-[12px] text-[#8b949e] mt-1">A note of its own, not under any other note.</p>
          <div className={`mt-3 flex gap-2 ${isMobile ? "flex-col" : "items-center"}`}>
            <label className="flex-1 flex items-center gap-2 h-10 rounded-lg bg-[#0d1117] border border-[#30363d] px-3">
              <Folder className="w-4 h-4 text-amber-400 shrink-0" />
              <select
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
                aria-label="Folder"
                className="flex-1 min-w-0 bg-transparent outline-none text-[14px] text-[#e6edf3] cursor-pointer"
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
  <li className="rounded-xl bg-[#161b22] border border-[#21262d] px-4 py-3 flex items-center gap-3">
    <div className="flex-1 min-w-0">
      <p className="text-[14px] text-[#e6edf3] truncate">{noteNameOf(s.path)}</p>
      <p className="text-[12px] text-[#6e7681] truncate">
        {s.trail.join(" › ")}
        {s.weak && <span className="ml-2 px-1.5 py-px rounded bg-[#21262d] text-[#8b949e]">weak match</span>}
      </p>
    </div>
    <button type="button" disabled={busy || (mode === "link" && !titleOk)} onClick={onPick} className={secondary}>
      {mode === "append" ? <PenLine className="w-4 h-4 text-sky-400" /> : <Link2 className="w-4 h-4 text-sky-400" />}
      <span className="truncate max-w-[14rem]">
        {mode === "append" ? "Append to" : "Link under"} <em className="not-italic font-semibold">{noteNameOf(s.path)}</em>
      </span>
    </button>
  </li>
);
