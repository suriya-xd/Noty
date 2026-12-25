import { useState } from "react";
import type { FC } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  ExternalLink,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  LogOut,
  Mail,
  MessagesSquare,
  RefreshCw,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { plural } from "../lib/plural";
import { useBackLayer } from "../platform/backNavigation";
import { ConfirmDialog } from "../ui/dialogs";
import { useEscapeKey } from "../ui/useEscapeKey";
import { GithubIcon } from "../ui/GithubIcon";
import { GitHubService } from "./githubService";
import { useGitHubSignIn } from "./useGitHubSignIn";

interface AccountSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  vaultPath: string;
  onAccountChanged: () => void;
  /** Number of uploaded files in the assets folder. */
  assetCount: number;
  /** Opens the uploaded files, which are kept out of the notes list. */
  onOpenAssets: () => void;
  /** Opens the guide to using the notes with an AI app. */
  onOpenAiGuide: () => void;
}

export const AccountSettingsModal: FC<AccountSettingsModalProps> = ({
  isOpen,
  onClose,
  vaultPath,
  onAccountChanged,
  assetCount,
  onOpenAssets,
  onOpenAiGuide,
}) => {
  useEscapeKey(isOpen, onClose);
  useBackLayer(isOpen, onClose);
  const [isConfirmingSignOut, setIsConfirmingSignOut] = useState(false);
  // Signing in again here is for another account: its storage takes over.
  const signIn = useGitHubSignIn(isOpen, onAccountChanged, true);
  const { device, error, copied } = signIn;
  if (!isOpen) return null;

  const currentUser = GitHubService.getStoredGitHubAuth()?.user;
  const signOut = async () => {
    setIsConfirmingSignOut(false);
    await GitHubService.signOut(vaultPath);
    onAccountChanged();
  };

  return (
    <div className="app-modal fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="app-modal-panel bg-page border border-rule-2 rounded-2xl shadow-2xl w-full max-w-lg text-zinc-100 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-rule-2 bg-leaf">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <GithubIcon className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Account & Settings
              </h2>
              <p className="text-xs text-zinc-400">
                Your account and where your notes are kept
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-white hover:bg-rule rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="space-y-3">
            <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block">
              Account
            </span>

            {currentUser ? (
              <div className="p-4 bg-leaf border border-rule-2 rounded-xl space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <img
                      src={currentUser.avatar_url}
                      alt={currentUser.login}
                      className="w-11 h-11 rounded-full border border-sky-500/40 shadow-sm"
                    />
                    <div>
                      <div className="text-sm font-bold text-white flex items-center gap-1.5">
                        <span>{currentUser.name || currentUser.login}</span>
                        <a
                          href={currentUser.html_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-zinc-400 hover:text-sky-400"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                      <div className="text-xs text-zinc-400">
                        @{currentUser.login}
                      </div>
                    </div>
                  </div>

                  <span className="px-2.5 py-1 rounded-full bg-emerald-950/60 border border-emerald-500/30 text-emerald-400 text-[11px] font-medium flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Connected</span>
                  </span>
                </div>

                {currentUser.email && (
                  <div className="text-xs text-zinc-400 flex items-center gap-1.5 pt-2 border-t border-rule-2/50 font-mono">
                    <Mail className="w-3.5 h-3.5 text-zinc-500" />
                    <span>{currentUser.email}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 bg-leaf border border-rule-2 rounded-xl text-center space-y-3">
                <User className="w-8 h-8 text-zinc-500 mx-auto" />
                <p className="text-xs text-zinc-400">
                  Not signed in. Your notes are kept on this device only.
                </p>
                <button
                  onClick={() => void signIn.start()}
                  disabled={signIn.isStarting}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold shadow-md shadow-sky-600/30 flex items-center gap-2 mx-auto cursor-pointer"
                >
                  <GithubIcon className="w-3.5 h-3.5" />
                  <span>Sign in with GitHub</span>
                </button>
              </div>
            )}
          </div>

          {device && (
            <div className="p-4 bg-sky-950/20 border border-sky-500/30 rounded-xl space-y-3 m-pop-in">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                  Sign in with another account
                </span>
                <button
                  onClick={signIn.cancel}
                  className="text-[11px] text-zinc-400 hover:text-white"
                >
                  Cancel
                </button>
              </div>

              <div className="bg-page border border-rule-2 rounded-lg p-3 flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-zinc-500 uppercase font-mono">
                    One-time code
                  </div>
                  <div className="text-lg font-black font-mono tracking-widest text-white">
                    {device.user_code}
                  </div>
                </div>

                <button
                  onClick={() => void signIn.copy()}
                  className="px-2.5 py-1.5 rounded-md bg-rule hover:bg-rule-2 text-zinc-300 text-xs flex items-center gap-1 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              <button
                onClick={signIn.openGitHub}
                className="w-full py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Open GitHub in Browser</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>

              {signIn.isWaiting && (
                <div className="flex items-center gap-2 text-[11px] text-sky-300">
                  <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                  <span>Waiting for your approval in the browser…</span>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="p-3 bg-rose-950/40 border border-rose-500/30 rounded-lg text-xs text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {currentUser && !device && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-1">
              <button
                onClick={() => void signIn.start()}
                disabled={signIn.isStarting}
                className="flex-1 px-3.5 py-2 rounded-lg bg-rule hover:bg-rule-2 text-zinc-200 hover:text-white border border-rule-2 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${signIn.isStarting ? "animate-spin" : ""}`} />
                <span>Use another account</span>
              </button>

              <button
                onClick={() => setIsConfirmingSignOut(true)}
                className="px-3.5 py-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}

          <div className="pt-4 border-t border-rule-2 space-y-2">
            <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block">
              Uploaded files
            </span>
            <button
              type="button"
              onClick={onOpenAssets}
              className="w-full p-3 bg-leaf hover:bg-leaf-2 border border-rule-2 rounded-xl flex items-center gap-2.5 text-xs text-zinc-300 transition-colors cursor-pointer"
            >
              <ImageIcon className="w-4 h-4 text-zinc-500 shrink-0" />
              <span className="flex-1 text-left">Images you've added to notes</span>
              <span className="text-zinc-500">
                {assetCount === 0 ? "None yet" : plural(assetCount, "file")}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />
            </button>
          </div>

          <div className="pt-4 border-t border-rule-2 space-y-2">
            <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block">
              AI apps
            </span>
            <button
              type="button"
              onClick={onOpenAiGuide}
              className="w-full p-3 bg-leaf hover:bg-leaf-2 border border-rule-2 rounded-xl flex items-center gap-2.5 text-xs text-zinc-300 transition-colors cursor-pointer"
            >
              <MessagesSquare className="w-4 h-4 text-zinc-500 shrink-0" />
              <span className="flex-1 text-left">Use your notes with an AI app</span>
              <span className="text-zinc-500">Optional</span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />
            </button>
          </div>

          <div className="pt-4 border-t border-rule-2 space-y-2">
            <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block">
              Notes folder on this device
            </span>
            <div className="p-3 bg-leaf border border-rule-2 rounded-xl flex items-center gap-2.5 text-xs text-zinc-300 font-mono break-all select-all">
              <HardDrive className="w-4 h-4 text-zinc-500 shrink-0" />
              <span>{vaultPath}</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-zinc-500 pt-1">
              <span>Each account has its own notes and workspaces.</span>
              <span>Noetic v{__APP_VERSION__}</span>
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={isConfirmingSignOut}
        title="Sign out of GitHub?"
        message="Your notes stay on this device. You will need to sign in again to sync."
        confirmLabel="Sign out"
        onConfirm={() => void signOut()}
        onClose={() => setIsConfirmingSignOut(false)}
      />
    </div>
  );
};
