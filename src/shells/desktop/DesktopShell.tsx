import { useCallback, useEffect, useState } from "react";
import type { FC } from "react";
import { NotePage } from "../../editor/NotePage";
import { isShortcut } from "../../platform/shortcuts";
import { isDialogOpen } from "../../ui/useEscapeKey";
import type { ShellProps } from "../shellProps";
import { Dashboard } from "./Dashboard";
import { NoteTabs } from "./NoteTabs";
import { SearchPalette } from "./SearchPalette";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

/** The desktop window: the top bar, the notes tree, and the open note or the dashboard. */
export const DesktopShell: FC<ShellProps> = (shell) => {
  const { notes, sync } = shell;
  const [searching, setSearching] = useState(false);
  const closeSearch = useCallback(() => setSearching(false), []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isShortcut(e, "f", true)) return;
      e.preventDefault();
      if (!isDialogOpen()) setSearching(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return (
    <>
      <TopBar {...shell} />
      <div className="flex-1 flex overflow-hidden">
        <Sidebar notes={notes} onOpenSettings={shell.openSettings} onOpenConflict={(path) => void sync.openConflicts(path)} />
        <main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
          <NoteTabs tabs={notes.tabs} activePath={notes.openPath} onSelect={(path) => void notes.openNote(path)} onClose={notes.closeTab} />
          {notes.openPath ? (
            <>
              {shell.noteBanner}
              <NotePage notes={notes} onPreviewImage={shell.previewImage} />
            </>
          ) : (
            <Dashboard notes={notes} onSearch={() => setSearching(true)} />
          )}
        </main>
      </div>
      {searching && <SearchPalette notes={notes} onClose={closeSearch} />}
    </>
  );
};
