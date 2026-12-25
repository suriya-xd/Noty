import type { FC } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowLeft, ArrowUpDown, ChevronRight, Folder, Image as ImageIcon, Layers, Link2, MessagesSquare, RefreshCw, User } from "lucide-react";
import { GitHubService } from "../../account/githubService";
import { plural } from "../../lib/plural";
import { assetFiles } from "../../notes/assets";
import { titleOf } from "../../notes/paths";
import { FILE_MARKS } from "../../sync/fileMark";
import { TONE } from "../../sync/syncLook";
import { runSyncAction, workspaceLabel } from "../shellProps";
import { SORT_LABEL } from "../../notes/customOrder";
import type { Phone } from "./phone";
import { IconButton, SectionLabel, StatusDot } from "./pieces";

const SettingsRow: FC<{
  icon: LucideIcon;
  label: string;
  value?: string;
  mono?: boolean;
  onClick?: () => void;
}> = ({ icon: Icon, label, value, mono, onClick }) => {
  const body = (
    <>
      <Icon className="w-5 h-5 text-soft shrink-0" />
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] text-ink-hi">{label}</span>
        {value && <span className={`block text-[13px] text-soft truncate ${mono ? "font-mono" : ""}`}>{value}</span>}
      </span>
      {onClick && <ChevronRight className="w-4 h-4 text-muted shrink-0" />}
    </>
  );
  const cls = "w-full min-h-[60px] px-4 py-2.5 flex items-center gap-3.5 text-left";
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} active:bg-leaf-2 transition-colors`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
};

/** Sync & settings: the sync state with its one action, what is waiting, the account and the notes folder. */
export const SettingsScreen: FC<{ phone: Phone; onClose: () => void }> = ({ phone, onClose }) => {
  const { shell, nav, marks, arranged, openSortMenu } = phone;
  const { notes, sync } = shell;
  const { summary } = sync;
  const tone = TONE[summary.tone];
  const account = GitHubService.getStoredGitHubAuth();
  const assetCount = assetFiles(notes.files).length;
  const changedFiles = (notes.status?.files ?? []).filter((f) => f.not_uploaded || f.has_remote_update);

  return (
    <div className="h-full flex flex-col bg-page">
      <header className="pt-safe px-safe shrink-0 border-b border-rule">
        <div className="h-14 landscape:h-12 px-1.5 flex items-center gap-1">
          <IconButton icon={ArrowLeft} label="Back" onClick={onClose} />
          <h1 className="font-headline text-[20px] font-semibold text-ink-hi">Sync & settings</h1>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-5 pb-10 space-y-7 landscape:w-full landscape:max-w-2xl landscape:mx-auto">
        <section className="rounded-2xl bg-leaf border border-rule p-5">
          <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${tone.iconWrap}`}>
            <summary.icon className="w-6 h-6" />
          </div>
          <h2 className="font-headline text-[20px] font-semibold text-ink-hi mt-4">{summary.headline}</h2>
          <p className="text-[15px] leading-relaxed text-soft mt-1.5">{summary.detail}</p>
          <button
            type="button"
            disabled={sync.working || !notes.status}
            onClick={() => runSyncAction(shell)}
            className={`m-press mt-5 w-full h-12 rounded-xl text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${
              summary.tone === "ok" ? "bg-rule text-ink-hi" : "bg-sky-500 text-on-accent"
            }`}
          >
            {sync.working && <RefreshCw className="w-4 h-4 animate-spin" />}
            <span>{sync.working ? "Working…" : summary.actionLabel}</span>
          </button>
          {summary.action === "conflicts" && (
            // Everything else keeps syncing while a note waits for its choice.
            <button
              type="button"
              disabled={sync.working || !notes.status}
              onClick={() => void sync.syncNow()}
              className="m-press mt-2 w-full h-12 rounded-xl text-[15px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60 bg-rule text-ink-hi"
            >
              Sync now
            </button>
          )}
        </section>

        {changedFiles.length > 0 && (
          <section>
            <SectionLabel>Changed files</SectionLabel>
            <ul className="rounded-2xl bg-leaf border border-rule overflow-hidden m-ruled">
              {changedFiles.map((f) => (
                <li key={f.path}>
                  <button
                    type="button"
                    onClick={() => nav.openFile(f.path)}
                    className="w-full min-h-[56px] px-4 flex items-center gap-3 text-left active:bg-leaf-2"
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-[15px] text-ink">{titleOf(f.path)}</span>
                      <span className="block text-[13px] text-soft">
                        {FILE_MARKS[marks.get(f.path) ?? "waiting"].label}
                      </span>
                    </span>
                    <StatusDot mark={marks.get(f.path)} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <SectionLabel>Workspace</SectionLabel>
          <div className="rounded-2xl bg-leaf border border-rule overflow-hidden m-ruled">
            <SettingsRow icon={Layers} label="Workspace" value={workspaceLabel(notes.status)} onClick={shell.openWorkspaces} />
            <SettingsRow icon={Link2} label="Backup" value={!notes.status?.remote_url ? "Off (not signed in)" : "On"} />
          </div>
        </section>

        <section>
          <SectionLabel>Account</SectionLabel>
          <button
            type="button"
            onClick={account ? shell.openSettings : shell.openSignIn}
            className="w-full rounded-2xl bg-leaf border border-rule p-4 flex items-center gap-3.5 text-left active:bg-leaf-2"
          >
            {account?.user.avatar_url ? (
              <img src={account.user.avatar_url} alt="" className="w-12 h-12 rounded-full bg-rule shrink-0" />
            ) : (
              <span className="w-12 h-12 rounded-full bg-rule flex items-center justify-center shrink-0">
                <User className="w-5 h-5 text-soft" />
              </span>
            )}
            <span className="flex-1 min-w-0">
              <span className="block text-[16px] font-medium text-ink-hi truncate">
                {account ? account.user.name || account.user.login : "Not signed in"}
              </span>
              <span className="block text-[14px] text-soft truncate">
                {account ? `@${account.user.login} on GitHub` : "Sign in to back up and sync"}
              </span>
            </span>
            <ChevronRight className="w-4 h-4 text-muted shrink-0" />
          </button>
        </section>

        <section>
          <SectionLabel>Notes</SectionLabel>
          <div className="rounded-2xl bg-leaf border border-rule overflow-hidden m-ruled">
            <SettingsRow icon={Folder} label="Location on this device" value={notes.vaultPath} mono />
            <SettingsRow icon={ArrowUpDown} label="Note order" value={SORT_LABEL[arranged.sortMode]} onClick={() => openSortMenu()} />
            <SettingsRow
              icon={ImageIcon}
              label="Uploaded files"
              value={assetCount === 0 ? "None yet" : plural(assetCount, "file")}
              onClick={shell.openAssets}
            />
          </div>
        </section>

        <section>
          <SectionLabel>AI apps</SectionLabel>
          <div className="rounded-2xl bg-leaf border border-rule overflow-hidden">
            <SettingsRow icon={MessagesSquare} label="Use your notes with an AI app" value="Optional" onClick={shell.openAiGuide} />
          </div>
        </section>

        <section>
          <SectionLabel>How saving works</SectionLabel>
          <p className="rounded-2xl bg-leaf border border-rule p-4 text-[14px] leading-relaxed text-soft">
            Notes save to this device as you type. They are backed up, and reach your other devices, when you leave a note or the app, or tap{" "}
            <span className="text-ink">Sync now</span>.
          </p>
        </section>

        <p className="text-center text-[13px] text-muted">Noetic {__APP_VERSION__}</p>
      </div>
    </div>
  );
};
