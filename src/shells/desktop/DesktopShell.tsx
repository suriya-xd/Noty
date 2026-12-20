import type { FC } from "react";
import { NotePage } from "../../editor/NotePage";
import type { ShellProps } from "../shellProps";
import { Dashboard } from "./Dashboard";
import { NoteTabs } from "./NoteTabs";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

/** The desktop window: the top bar, the notes tree, and the open note or the dashboard. */
export const DesktopShell: FC<ShellProps> = (shell) => {
  const { notes, sync } = shell;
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
            <Dashboard notes={notes} />
          )}
        </main>
      </div>
    </>
  );
};
