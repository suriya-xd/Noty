import { useRef, useState } from "react";
import type { FC, RefObject } from "react";
import { ArrowLeft, ArrowLeftRight, FolderInput, Image as ImageIcon, MoreVertical, Pencil, Pin, PinOff, Redo2, Search, Trash2, Undo2 } from "lucide-react";
import type { EditorHandle } from "../../editor/Editor";
import type { HistoryStatus } from "../../editor/editorHistory";
import { FORMAT_BUTTONS } from "../../editor/FormatToolbar";
import { NotePage, keepFocus } from "../../editor/NotePage";
import { folderOf, isCanvas, titleOf } from "../../notes/paths";
import { isPinned, togglePin } from "../../notes/quickAccess";
import { PushedScreen, canScrollToward } from "../../ui/touch/gestures";
import { Sheet, SheetAction } from "../../ui/touch/touchUi";
import type { Phone } from "./phone";
import { IconButton } from "./pieces";
import { useKeyboardOverlap, useLandscape } from "./screen";

/** Where a swipe may start to take the note away: not in selected text, a handle, or anything that scrolls sideways. */
const swipeFrom = (isBoard: boolean) => (e: TouchEvent, el: HTMLElement) => {
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest(".cm-block-handle, .cm-md-image-resize, .canvas-handle, input, textarea, select")) return false;
  // On a canvas the finger pans the board, so only the title bar takes the swipe.
  if (isBoard && !target?.closest("header")) return false;
  // Back only closes find, which would leave the note swiped away but still open.
  if (el.querySelector("[data-find-bar]")) return false;
  return !canScrollToward(target, el, 1);
};
/** Text being selected keeps the finger. */
const selectingText = () => {
  const selection = window.getSelection();
  return !!selection && !selection.isCollapsed;
};

const Note: FC<{ phone: Phone; path: string }> = ({ phone, path }) => {
  const { shell, nav, sheets } = phone;
  const { notes } = shell;
  const { landscape, cramped } = useLandscape();
  const editorApi = useRef<EditorHandle | null>(null);
  const [saveState, setSaveState] = useState<"synced" | "saving">("synced");
  const [undoState, setUndoState] = useState<HistoryStatus>({ canUndo: false, canRedo: false });
  const [menuOpen, setMenuOpen] = useState(false);
  const canvas = isCanvas(path);
  const parent = folderOf(path);
  const formatButtons = FORMAT_BUTTONS.filter((b) => b !== "divider");
  const undoRedo = [
    { label: "Undo", icon: Undo2, enabled: undoState.canUndo, run: () => editorApi.current?.undo() },
    { label: "Redo", icon: Redo2, enabled: undoState.canRedo, run: () => editorApi.current?.redo() },
  ];

  return (
    <>
      <div className="h-full flex flex-col bg-page">
        {/* Sideways with the keyboard up there's room only for the page and the formatting bar;
            Undo and Redo move into the bar meanwhile. */}
        <header className={`pt-safe px-safe bg-page border-b border-rule shrink-0 ${cramped ? "hidden" : ""}`}>
          <div className="h-14 landscape:h-12 px-1.5 flex items-center gap-0.5">
            <IconButton icon={ArrowLeft} label="Back" onClick={nav.leaveNote} />
            <button
              type="button"
              onClick={() => sheets.rename({ path, isDirectory: false })}
              aria-label={`${titleOf(path)}. Rename`}
              className="flex-1 min-w-0 h-11 px-2 rounded-xl text-left active:bg-leaf"
            >
              <span className="block truncate font-headline text-[17px] font-semibold text-ink-hi leading-tight">{titleOf(path)}</span>
              <span className="block truncate text-[12px] text-soft leading-tight mt-0.5" aria-live="polite">
                {canvas
                  ? parent || "Canvas"
                  : saveState === "saving"
                  ? "Saving…"
                  : `Saved on device${parent ? ` · ${parent}` : ""}`}
              </span>
            </button>
            {!canvas &&
              undoRedo.map((b) => (
                <button
                  key={b.label}
                  type="button"
                  aria-label={b.label}
                  disabled={!b.enabled}
                  {...keepFocus}
                  onClick={b.run}
                  className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center text-ink-2 active:bg-rule active:text-ink-hi disabled:text-faint disabled:active:bg-transparent transition-colors"
                >
                  <b.icon className="w-5 h-5" />
                </button>
              ))}
            <IconButton icon={MoreVertical} label="Note options" onClick={() => setMenuOpen(true)} />
          </div>
        </header>

        {shell.noteBanner}
        <NotePage
          touch
          notes={notes}
          apiRef={editorApi}
          onSaveStatusChange={setSaveState}
          onHistoryChange={setUndoState}
          onOpenFile={nav.openFile}
          onPreviewImage={shell.previewImage}
        />

        {!canvas && (
          <div className="shrink-0 bg-leaf border-t border-rule pb-safe px-safe">
            <div
              role="toolbar"
              aria-label="Formatting"
              className={`h-12 px-1 flex items-center overflow-x-auto no-scrollbar ${landscape ? "max-w-[760px] mx-auto" : ""}`}
            >
              {cramped &&
                undoRedo.map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    aria-label={b.label}
                    disabled={!b.enabled}
                    {...keepFocus}
                    onClick={b.run}
                    className="w-11 h-11 shrink-0 rounded-lg flex items-center justify-center text-ink-2 active:bg-rule-2 active:text-ink-hi disabled:text-faint"
                  >
                    <b.icon className="w-5 h-5" />
                  </button>
                ))}
              {cramped && <span aria-hidden className="w-px h-6 mx-1 bg-rule-2 shrink-0" />}
              {formatButtons.map((b) => (
                <button
                  key={b.kind}
                  type="button"
                  aria-label={b.label}
                  {...keepFocus}
                  onClick={() => editorApi.current?.format(b.kind)}
                  className="min-w-11 h-11 px-1 shrink-0 rounded-lg flex items-center justify-center text-ink-2 active:bg-rule-2 active:text-ink-hi"
                >
                  {b.icon ? <b.icon className="w-5 h-5" /> : <span className="font-mono text-[13px] font-semibold">{b.text}</span>}
                </button>
              ))}
              <button
                type="button"
                aria-label="Insert image"
                {...keepFocus}
                onClick={() => editorApi.current?.openInsertImage()}
                className="w-11 h-11 shrink-0 rounded-lg flex items-center justify-center text-ink-2 active:bg-rule-2 active:text-ink-hi"
              >
                <ImageIcon className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}
      </div>
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={titleOf(path)}>
        {!canvas && (
          <>
            <SheetAction
              icon={Search}
              label="Find in note"
              onClick={() => {
                setMenuOpen(false);
                editorApi.current?.openFind();
              }}
            />
            <SheetAction
              icon={ArrowLeftRight}
              label="Links & backlinks"
              hint="Notes this one links to, and notes linking here"
              onClick={() => {
                setMenuOpen(false);
                editorApi.current?.toggleLinks();
              }}
            />
            <SheetAction
              icon={ImageIcon}
              label="Insert image"
              onClick={() => {
                setMenuOpen(false);
                editorApi.current?.openInsertImage();
              }}
            />
          </>
        )}
        <SheetAction
          icon={isPinned(path) ? PinOff : Pin}
          label={isPinned(path) ? "Unpin from dashboard" : "Pin to dashboard"}
          onClick={() => {
            setMenuOpen(false);
            togglePin(path, false);
          }}
        />
        <SheetAction
          icon={Pencil}
          label="Rename"
          onClick={() => {
            setMenuOpen(false);
            sheets.rename({ path, isDirectory: false });
          }}
        />
        <SheetAction
          icon={FolderInput}
          label="Move to folder"
          onClick={() => {
            setMenuOpen(false);
            sheets.move(path);
          }}
        />
        <SheetAction
          icon={Trash2}
          label="Delete"
          tone="danger"
          onClick={() => {
            setMenuOpen(false);
            sheets.remove({ path, isDirectory: false });
          }}
        />
      </Sheet>
    </>
  );
};

/** The open note, over whatever it was opened from; a swipe from the left puts it away. */
export const NoteScreen: FC<{ phone: Phone; underRef: RefObject<HTMLDivElement | null> }> = ({ phone, underRef }) => {
  const path = phone.shell.notes.openPath;
  const keyboardOverlap = useKeyboardOverlap();
  return (
    <PushedScreen
      open={!!path}
      onSwipedBack={phone.nav.leaveNote}
      underRef={underRef}
      accept={swipeFrom(!!path && isCanvas(path))}
      blocked={selectingText}
      // Ends where the keyboard begins, so the formatting bar sits right above it.
      style={{ bottom: keyboardOverlap }}
      label="Note"
    >
      {path && <Note phone={phone} path={path} />}
    </PushedScreen>
  );
};
