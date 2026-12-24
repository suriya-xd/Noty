import { useCallback, useEffect, useRef, useState } from "react";
import type { FC, MutableRefObject } from "react";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  keymap,
  highlightActiveLine,
} from "@codemirror/view";
import { nativeTyping } from "./nativeTyping";
import { orderedListRenumbering } from "./listNumbering";
import { defaultKeymap } from "@codemirror/commands";
import { markdownTables } from "./markdownTables";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import {
  obsidianLivePreviewPlugin,
  obsidianTheme,
  livePreviewConfigFacet,
} from "./obsidianLivePreview";
import { applyFormat, findLinkAt, setLinkPrompt } from "./editorCommands";
import { LinkPopover } from "./LinkPopover";
import type { LinkPopoverState } from "./LinkPopover";
import { historyStatus, limitedHistory, limitedRedo, limitedUndo } from "./editorHistory";
import type { HistoryStatus } from "./editorHistory";
import { keepCursorClear } from "./cursorVisibility";
import { registerPendingEdits } from "../notes/pendingEdits";
import { useBackLayer } from "../platform/backNavigation";
import { inlineTitle } from "./inlineTitle";
import { useLatest } from "../lib/useLatest";
import { linkIndex } from "../notes/links/linkIndex";
import { pagesRead } from "../notes/readPages";
import { fileNameFromTitle } from "../notes/noteTitle";
import { asPage, folderOf, isNote, joinPath, linkNameOf } from "../notes/paths";
import type { OpenFileOptions, RenameHandler } from "../notes/useNotes";
import { blockDragHandle } from "./blockDrag";
import type { FormatKind } from "./editorCommands";
import { EditorHeader } from "./EditorHeader";
import { FormatToolbar } from "./FormatToolbar";
import { FindBar } from "./FindBar";
import { findField, findInNote, findSpec, samePlace, stepSpec } from "./findInNote";
import { isDialogOpen, useEscapeKey } from "../ui/useEscapeKey";
import { isShortcut } from "../platform/shortcuts";
import { BacklinksPanel } from "./BacklinksPanel";
import { InsertImageModal } from "./InsertImageModal";
import { openExternal } from "../platform/noeticBridge";
import { altTextFor, imageFromDataTransfer } from "../notes/imageUpload";
import type { VaultEntry } from "../platform/types";

/** What find was at when its editor was taken down. */
export interface FindPlace {
  path: string;
  query: string;
  text: string;
  /** Where the current match was in `text`. */
  at: number;
}

/** Imperative commands API, used by the mobile shell's own toolbar. */
export interface EditorHandle {
  /** Applies or removes a piece of Markdown formatting at the cursor / selection. */
  format: (kind: FormatKind) => void;
  openInsertImage: () => void;
  toggleLinks: () => void;
  openFind: () => void;
  undo: () => void;
  redo: () => void;
}

interface EditorProps {
  /** "full" shows the desktop header bar; "minimal" renders only the document (host supplies chrome). */
  chrome?: "full" | "minimal";
  apiRef?: MutableRefObject<EditorHandle | null>;
  onSaveStatusChange?: (status: "synced" | "saving") => void;
  /** Whether Undo and Redo can be used, for a host that shows its own buttons. */
  onHistoryChange?: (status: HistoryStatus) => void;
  filePath: string;
  initialContent: string;
  vaultPath: string;
  vaultFiles: VaultEntry[];
  onSave: (filePath: string, content: string) => Promise<void>;
  onRenameFile: RenameHandler;
  onOpenFile: (path: string, options?: OpenFileOptions) => void;
  onCreateFile: (newFilePath: string, options?: OpenFileOptions) => void;
  onClose?: () => void;
  /** Saves an image with the notes; null when it couldn't be. */
  onAddImage: (file: File) => Promise<string | null>;
  onPreviewImage: (src: string, alt?: string, title?: string) => void;
  /** Opens find with these words, for a note opened from a search. */
  findRequest: { path: string; query: string } | null;
  /** Called once that is done, so an editor rebuilt after a sync doesn't do it again. */
  onFindRequestUsed: () => void;
  /** Outlives this editor, so find goes on where it was when a sync rebuilds it. */
  findPlaceRef: MutableRefObject<FindPlace | null>;
}

// Colours go through the note-text variables (index.css), so a note gets the app's colours;
// the fallbacks are a canvas card's.
const markdownHighlightStyle = HighlightStyle.define([
  { tag: tags.strong, fontWeight: "bold", color: "var(--md-strong, #ffffff)" },
  { tag: tags.emphasis, fontStyle: "italic", color: "var(--md-text-2, #e2e8f0)" },
  { tag: tags.link, color: "var(--md-accent, #38bdf8)", textDecoration: "underline" },
  {
    tag: tags.monospace,
    color: "var(--md-accent-2, #7dd3fc)",
    backgroundColor: "rgba(22, 27, 34, 0.8)",
    padding: "1px 4px",
    borderRadius: "4px",
  },
  { tag: tags.keyword, color: "var(--md-accent, #38bdf8)" },
  { tag: tags.atom, color: "var(--md-atom, #a78bfa)" },
  { tag: tags.meta, color: "var(--md-dimmer, #64748b)" },
]);

const SAVE_DELAY_MS = 500;

export const Editor: FC<EditorProps> = ({
  filePath,
  initialContent,
  vaultPath,
  vaultFiles,
  onSave,
  onRenameFile,
  onOpenFile,
  onCreateFile,
  onClose,
  onAddImage,
  onPreviewImage,
  findRequest,
  onFindRequestUsed,
  findPlaceRef,
  chrome = "full",
  apiRef,
  onSaveStatusChange,
  onHistoryChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorViewRef = useRef<EditorView | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [showBacklinks, setShowBacklinks] = useState(false);
  const [isInsertImageOpen, setIsInsertImageOpen] = useState(false);
  const [linkPopover, setLinkPopover] = useState<LinkPopoverState | null>(null);
  const [size, setSize] = useState({ words: 0, chars: 0 });
  const [saveStatus, setSaveStatus] = useState<"synced" | "saving">("synced");
  const [undoState, setUndoState] = useState<HistoryStatus>({ canUndo: false, canRedo: false });

  /** The find bar; null while it is closed. */
  const [find, setFind] = useState<{ query: string; count: number; current: number; focusRequest: number } | null>(null);

  // On phones, Back closes find or the links panel before leaving the note.
  useBackLayer(chrome === "minimal" && showBacklinks, () => setShowBacklinks(false));
  const closeFind = () => {
    setFind(null);
    const view = editorViewRef.current;
    if (!view) return;
    view.dispatch(findSpec(view.state, ""));
    if (chrome === "full") view.focus();
  };
  useBackLayer(chrome === "minimal" && !!find, closeFind);
  useEscapeKey(!!find, closeFind, false);
  const findQuery = (query: string) => {
    const view = editorViewRef.current;
    if (!view) return;
    setFind((prev) => ({ count: 0, current: -1, focusRequest: 0, ...prev, query }));
    view.dispatch(findSpec(view.state, query));
  };
  const stepFind = (by: 1 | -1) => {
    const view = editorViewRef.current;
    const step = view && stepSpec(view.state, by);
    if (step) view.dispatch(step);
  };
  /** Opens find with the selected words in it. Already open: back to its box. */
  const openFind = useCallback(() => {
    const view = editorViewRef.current;
    if (!view) return;
    setFind((prev) => ({ query: "", count: 0, current: -1, ...prev, focusRequest: (prev?.focusRequest ?? 0) + 1 }));
    if (view.state.field(findField).query) return;
    const { from, to } = view.state.selection.main;
    const selected = view.state.sliceDoc(from, to);
    if (!selected.trim() || selected.includes("\n")) return;
    setFind((prev) => prev && { ...prev, query: selected });
    view.dispatch(findSpec(view.state, selected, from));
  }, []);
  useEffect(() => {
    // On the window: the focus is often outside the text, as when a note was just opened.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isShortcut(e, "f") || isDialogOpen()) return;
      e.preventDefault();
      openFind();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openFind]);

  const latestContentRef = useRef(initialContent);
  const latestPathRef = useRef(filePath);

  const renamingRef = useRef(false);
  const selfRenameTargetRef = useRef<string | null>(null);

  // The editor is rebuilt when a different note is opened, but not when this note is renamed
  // because its inline title was edited: a rebuild would reset the document and throw the cursor back to
  // the top while the user is typing. `key` only advances for a path change that wasn't ours.
  const sessionRef = useRef({ path: filePath, key: 0 });
  if (sessionRef.current.path !== filePath) {
    const adopted = filePath === selfRenameTargetRef.current;
    sessionRef.current = { path: filePath, key: sessionRef.current.key + (adopted ? 0 : 1) };
    if (adopted) selfRenameTargetRef.current = null;
  }
  const sessionKey = sessionRef.current.key;

  useEffect(() => {
    onSaveStatusChange?.(saveStatus);
  }, [saveStatus, onSaveStatusChange]);

  useEffect(() => {
    onHistoryChange?.(undoState);
  }, [undoState, onHistoryChange]);

  const runUndo = useCallback(() => {
    const view = editorViewRef.current;
    if (view) limitedUndo(view);
  }, []);
  const runRedo = useCallback(() => {
    const view = editorViewRef.current;
    if (view) limitedRedo(view);
  }, []);

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      format(kind) {
        if (editorViewRef.current) applyFormat(editorViewRef.current, kind);
      },
      openInsertImage: () => setIsInsertImageOpen(true),
      toggleLinks: () => setShowBacklinks((v) => !v),
      openFind,
      undo: runUndo,
      redo: runRedo,
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, runUndo, runRedo, openFind]);

  const handleInsertImage = useCallback(
    (imagePathOrUrl: string, altText?: string) => {
      const view = editorViewRef.current;
      const alt = altText ? altText.trim() : "";
      const imageMarkdown = `\n![${alt}](${imagePathOrUrl})\n`;
      if (view) {
        const currentPos = view.state.selection.main.head;
        view.dispatch({
          changes: { from: currentPos, insert: imageMarkdown },
          selection: { anchor: currentPos + imageMarkdown.length },
        });
        view.focus();
      } else {
        const nextContent = latestContentRef.current + imageMarkdown;
        latestContentRef.current = nextContent;
        void onSave(filePath, nextContent);
      }
    },
    [filePath, onSave]
  );

  /** Saves a pasted or dropped image with the notes and inserts it at the cursor. */
  const saveAndInsertFile = async (file: File) => {
    const path = await onAddImage(file);
    if (path) handleInsertImage(path, altTextFor(file));
  };

  const onPreviewImageRef = useLatest(onPreviewImage);
  const saveAndInsertFileRef = useLatest(saveAndInsertFile);
  const onSaveRef = useLatest(onSave);
  const followLinkRef = useLatest((target: string, options: OpenFileOptions) => {
    const page = linkIndex.resolve(target, latestPathRef.current);
    if (page !== null) onOpenFile(page, options);
    else onCreateFile(asPage(target), options);
  });

  // Only the path is tracked here. `initialContent` is echoed back by the parent after every
  // autosave and can be older than what is in the editor; copying it into latestContentRef made a
  // pending save write stale text. The editor effect below seeds content when a note is opened.
  useEffect(() => {
    latestPathRef.current = filePath;
  }, [filePath]);

  /** Writes what is waiting to be saved now, instead of after the delay. */
  const flushSave = useCallback(async () => {
    if (!debounceTimerRef.current) return;
    clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = null;
    await onSaveRef.current(latestPathRef.current, latestContentRef.current);
    // Unless more was typed meanwhile.
    if (!debounceTimerRef.current) setSaveStatus("synced");
  }, [onSaveRef]);

  const updateStats = (text: string) => {
    const trimmed = text.trim();
    setSize({ words: trimmed ? trimmed.split(/\s+/).length : 0, chars: text.length });
  };

  const scheduleSave = useCallback(
    (newContent: string) => {
      latestContentRef.current = newContent;
      setSaveStatus("saving");

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }

      const save = () => {
        // A rename in flight moves the file under us; saving now could recreate the old name.
        if (renamingRef.current) {
          debounceTimerRef.current = setTimeout(save, 150);
          return;
        }
        void flushSave();
      };
      debounceTimerRef.current = setTimeout(save, SAVE_DELAY_MS);
    },
    [flushSave]
  );

  /**
   * Renames the note's file to `wanted` (the inline title was edited). Resolves to the name used,
   * or false when refused. Pending text is saved first so nothing is written to the old name after.
   */
  const renameFromTitle = async (wanted: string): Promise<string | false> => {
    const path = latestPathRef.current;
    const name = fileNameFromTitle(wanted);
    if (!name) return false;
    if (name === linkNameOf(path)) return name;
    if (renamingRef.current) return false;

    const newPath = joinPath(folderOf(path), `${name}.md`);
    renamingRef.current = true;
    try {
      await flushSave();
      selfRenameTargetRef.current = newPath;
      if (!(await onRenameFile(path, newPath, { fromTitle: true }))) {
        selfRenameTargetRef.current = null;
        return false;
      }
      latestPathRef.current = newPath;
      return name;
    } finally {
      renamingRef.current = false;
    }
  };
  const renameFromTitleRef = useLatest(renameFromTitle);

  useEffect(
    () =>
      registerPendingEdits(async () => {
        if (!renamingRef.current) await flushSave();
      }),
    [flushSave]
  );

  useEffect(() => {
    if (!containerRef.current) return;

    if (editorViewRef.current) {
      editorViewRef.current.destroy();
      editorViewRef.current = null;
    }

    latestContentRef.current = initialContent;
    updateStats(initialContent);
    const hasTitle = isNote(filePath);

    let lastLinkOpenAt = 0;

    const startState = EditorState.create({
      doc: initialContent,
      extensions: [
        highlightActiveLine(),
        limitedHistory(),
        // Phones: keep the line being written on clear of the on-screen keyboard.
        chrome === "minimal" ? keepCursorClear() : [],
        markdown(),
        syntaxHighlighting(markdownHighlightStyle, { fallback: true }),
        livePreviewConfigFacet.of({
          vaultPath,
          onPreviewImage: (src, alt, title) => onPreviewImageRef.current(src, alt, title),
        }),
        obsidianLivePreviewPlugin,
        obsidianTheme,
        markdownTables(),
        blockDragHandle(),
        findInNote(),
        inlineTitle({
          getTitle: () => (hasTitle ? linkNameOf(latestPathRef.current) : null),
          onCommit: (name) => renameFromTitleRef.current(name),
        }),
        keymap.of([
          {
            key: "Mod-Shift-i",
            run: () => {
              setIsInsertImageOpen(true);
              return true;
            },
          },
          { key: "Mod-b", run: (v) => applyFormat(v, "bold") },
          { key: "Mod-i", run: (v) => applyFormat(v, "italic") },
          { key: "Mod-k", run: (v) => applyFormat(v, "link") },
          ...defaultKeymap,
        ]),
        EditorView.lineWrapping,
        nativeTyping,
        orderedListRenumbering,
        EditorView.domEventHandlers({
          // Links are followed on mousedown, before the editor moves the cursor. Letting the press
          // through put the cursor on the link's line, which reveals that line's raw Markdown and
          // shifts the text under the pointer, so the click never landed on the link (and a slight
          // drag turned into a multi-line selection that revealed every line it touched).
          // Shift+click opens the note in a new tab.
          mousedown(event, v) {
            if (event.button !== 0) return false;
            // Web links act as hyperlinks: a click opens them. On a phone a tap shows a small
            // menu instead (Open / Edit / Remove), since there's no other way to edit a link
            // whose Markdown is hidden.
            const linkEl = (event.target as HTMLElement)?.closest("[data-href]") as HTMLElement | null;
            if (linkEl?.dataset.href) {
              event.preventDefault();
              if (chrome === "minimal") {
                const pos = v.posAtDOM(linkEl);
                const link = findLinkAt(v, pos, pos);
                if (link) setLinkPopover({ mode: "actions", link });
              } else {
                void openExternal(linkEl.dataset.href);
              }
              return true;
            }
            const targetEl = (event.target as HTMLElement)?.closest("[data-wikilink-target]") as HTMLElement | null;
            if (!targetEl?.dataset.wikilinkTarget) return false;
            event.preventDefault();
            lastLinkOpenAt = Date.now();
            followLinkRef.current(targetEl.dataset.wikilinkTarget, { newTab: event.shiftKey });
            return true;
          },
          click(event) {
            const targetEl = (event.target as HTMLElement)?.closest("[data-wikilink-target]") as HTMLElement | null;
            if (targetEl && targetEl.dataset.wikilinkTarget) {
              event.preventDefault();
              event.stopPropagation();
              // Fallback for input that produces a click without a mousedown; skip the click that
              // belongs to a press already handled above.
              if (Date.now() - lastLinkOpenAt > 700) {
                followLinkRef.current(targetEl.dataset.wikilinkTarget, { newTab: event.shiftKey });
              }
              return true;
            }
            return false;
          },
          // Pasting an image (Ctrl/Cmd+V, or Paste from the phone's text menu) saves it with the
          // note's other images and inserts it.
          paste(event) {
            const file = imageFromDataTransfer(event.clipboardData);
            if (!file) return false;
            event.preventDefault();
            void saveAndInsertFileRef.current(file);
            return true;
          },
          // Phone keyboards (e.g. Gboard's clipboard strip) insert images as an input event
          // rather than a paste.
          beforeinput(event) {
            const e = event as InputEvent;
            if (!e.inputType?.startsWith("insertFrom") && e.inputType !== "insertReplacementText") return false;
            const file = imageFromDataTransfer(e.dataTransfer);
            if (!file) return false;
            event.preventDefault();
            void saveAndInsertFileRef.current(file);
            return true;
          },
          drop(event) {
            const file = imageFromDataTransfer(event.dataTransfer);
            if (!file) return false;
            event.preventDefault();
            void saveAndInsertFileRef.current(file);
            return true;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.transactions.length > 0) {
            const next = historyStatus(update.view);
            setUndoState((prev) =>
              prev.canUndo === next.canUndo && prev.canRedo === next.canRedo ? prev : next
            );
          }
          const found = update.state.field(findField);
          if (found !== update.startState.field(findField)) {
            setFind((prev) => prev && { ...prev, count: found.matches.length, current: found.current });
          }
          if (update.docChanged) {
            const currentText = update.state.doc.toString();
            updateStats(currentText);
            scheduleSave(currentText);
            pagesRead([[latestPathRef.current, currentText]]);
          }
        }),
      ],
    });

    const view = new EditorView({
      state: startState,
      parent: containerRef.current,
    });

    editorViewRef.current = view;
    // The link button and Ctrl/Cmd+K open the link popup for this note.
    setLinkPrompt(view, (request) => setLinkPopover({ mode: "edit", request }));
    setLinkPopover(null);
    setUndoState({ canUndo: false, canRedo: false });
    const place = findPlaceRef.current;
    findPlaceRef.current = null;
    if (place?.path === filePath) {
      setFind({ query: place.query, count: 0, current: -1, focusRequest: 0 });
      view.dispatch(findSpec(view.state, place.query, samePlace(place.text, view.state.doc.toString(), place.at)));
    } else setFind(null);

    return () => {
      // Leaving this note with a save still pending: write it now instead of dropping the last
      // half-second of typing.
      void flushSave();
      const { query, matches, current } = view.state.field(findField);
      const at = matches[current]?.from ?? 0;
      findPlaceRef.current = query ? { path: latestPathRef.current, query, text: view.state.doc.toString(), at } : null;
      setLinkPrompt(view, null);
      view.destroy();
    };
    // Rebuild only when a different note (or vault) is opened (`sessionKey`, not the path itself). The callbacks are read through refs:
    // the parent passes new function identities on every render (after each autosave and each status
    // poll), and rebuilding on those reset the document and threw the cursor back to the first line.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey, vaultPath]);

  // After the effect above, which makes the view of a note that was just opened.
  useEffect(() => {
    if (findRequest?.path !== filePath) return;
    findQuery(findRequest.query);
    onFindRequestUsed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findRequest]);

  return (
    <div className="flex-1 flex flex-col h-full bg-page overflow-hidden">
      {chrome === "full" && (
        <>
          <EditorHeader
            filePath={filePath}
            onClose={onClose}
            onRename={(newPath) => void onRenameFile(filePath, newPath)}
            history={undoState}
            onUndo={runUndo}
            onRedo={runRedo}
            onInsertImage={() => setIsInsertImageOpen(true)}
            onFind={openFind}
            linksShown={showBacklinks}
            onToggleLinks={() => setShowBacklinks(!showBacklinks)}
            saveStatus={saveStatus}
            size={size}
          />
          <FormatToolbar onFormat={(kind) => editorViewRef.current && applyFormat(editorViewRef.current, kind)} />
        </>
      )}

      {find && (
        <FindBar {...find} touch={chrome === "minimal"} onQuery={findQuery} onStep={stepFind} onClose={closeFind} />
      )}

      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto selection:bg-sky-500/25"
      />

      {showBacklinks && (
        <BacklinksPanel
          currentFilePath={filePath}
          onOpenFile={onOpenFile}
          onCreateFile={onCreateFile}
        />
      )}

      <LinkPopover view={editorViewRef.current} state={linkPopover} onChange={setLinkPopover} />

      <InsertImageModal
        isOpen={isInsertImageOpen}
        vaultPath={vaultPath}
        vaultFiles={vaultFiles}
        onClose={() => setIsInsertImageOpen(false)}
        onInsertImage={handleInsertImage}
        onAddImage={onAddImage}
        title={`Insert Image into ${filePath}`}
      />
    </div>
  );
};
