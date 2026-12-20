import type { FC } from "react";
import { AlertCircle, ArrowRight, Check, Copy, ExternalLink, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { useGitHubSignIn } from "../../account/useGitHubSignIn";
import { useEscapeKey } from "../../ui/useEscapeKey";
import { GithubIcon } from "../../ui/GithubIcon";

interface OnboardingModalProps {
  isOpen: boolean;
  /** Called once an account is signed in; the host continues to naming or choosing a workspace. */
  onAuthenticated: () => void;
  onCancel: () => void;
}

export const OnboardingModal: FC<OnboardingModalProps> = ({ isOpen, onAuthenticated, onCancel }) => {
  useEscapeKey(isOpen, onCancel);
  const signIn = useGitHubSignIn(isOpen, onAuthenticated, true);
  const { device, error, copied } = signIn;
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto">
      <div className="bg-page border border-rule-2 rounded-2xl shadow-2xl w-full max-w-xl text-zinc-100 overflow-hidden m-rise-in flex flex-col max-h-[90vh]">
        <div className="px-6 py-5 border-b border-rule-2 bg-leaf/90 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-sky-500 via-indigo-500 to-purple-500 flex items-center justify-center shadow-lg shadow-sky-500/25">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold text-white tracking-tight">Set up Noetic</h1>
            <p className="text-xs text-zinc-400">Sign in once to back up your notes and sync them across devices.</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <div className="space-y-6">
            <div className="text-center max-w-md mx-auto pt-2">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-sky-500/20 via-indigo-500/20 to-purple-500/20 border border-sky-500/30 flex items-center justify-center text-white mx-auto mb-3 shadow-lg shadow-sky-500/10">
                <GithubIcon className="w-7 h-7" />
              </div>
              <h2 className="text-lg font-bold text-white tracking-tight">
                Sign in with GitHub
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                Approve Noetic in your browser with a one-time code. Noetic then keeps your notes backed up and in sync, privately, in your own account.
              </p>
            </div>

            {!device ? (
              <div className="max-w-md mx-auto p-6 bg-leaf/90 border border-rule-2 rounded-2xl text-center space-y-4 shadow-xl">
                <p className="text-xs text-zinc-300 leading-relaxed">
                  You'll get a short code to enter on GitHub. No password is stored in the app.
                </p>

                <button
                  type="button"
                  onClick={() => void signIn.start()}
                  disabled={signIn.isStarting}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-sky-500 via-indigo-500 to-purple-600 hover:from-sky-400 hover:to-purple-500 text-white font-semibold text-sm shadow-lg shadow-sky-500/25 flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-50"
                >
                  {signIn.isStarting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Connecting to GitHub...</span>
                    </>
                  ) : (
                    <>
                      <GithubIcon className="w-4 h-4" />
                      <span>Sign in with GitHub</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                {error && (
                  <div className="p-3 bg-rose-950/40 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-start gap-2 text-left">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-md mx-auto p-6 bg-leaf border border-sky-500/30 rounded-2xl space-y-5 shadow-2xl relative overflow-hidden">
                <div className="text-center space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                    Your one-time code
                  </span>
                  <p className="text-xs text-zinc-400">
                    Copy this code, open GitHub in your browser, and approve Noetic.
                  </p>
                </div>

                <div className="bg-page border border-rule-2 rounded-xl p-4 flex items-center justify-between">
                  <div>
                    <div className="text-[10px] text-zinc-500 uppercase font-mono tracking-wider">
                      One-time code
                    </div>
                    <div className="text-2xl font-black font-mono tracking-widest text-white mt-0.5">
                      {device.user_code}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void signIn.copy()}
                    className="px-3 py-2 rounded-lg bg-rule hover:bg-rule-2 text-zinc-200 border border-rule-2 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Copy code to clipboard"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={signIn.openGitHub}
                  className="w-full py-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold text-sm shadow-lg shadow-sky-600/30 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <span>Open GitHub</span>
                  <ExternalLink className="w-4 h-4" />
                </button>

                <div className="p-3 bg-sky-950/20 border border-sky-500/20 rounded-xl flex items-center gap-3">
                  <div className="relative flex items-center justify-center">
                    <span className={`w-3 h-3 rounded-full bg-sky-400 absolute ${signIn.isWaiting ? "animate-ping" : ""}`} />
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-400 relative" />
                  </div>
                  <div className="flex-1 text-xs text-sky-200">
                    <span className="font-medium">
                      {signIn.isWaiting ? "Waiting for your approval in the browser…" : "Sign-in paused"}
                    </span>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Noetic continues by itself once you approve.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void signIn.start()}
                    disabled={signIn.isStarting}
                    className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-rule"
                    title="Get a new code"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${signIn.isStarting ? "animate-spin" : ""}`} />
                  </button>
                </div>

                {error && (
                  <div className="p-3 bg-rose-950/40 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-start gap-2 text-left">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-rule-2 bg-leaf flex items-center justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
          >
            Not now, keep notes on this device
          </button>
        </div>
      </div>
    </div>
  );
};
