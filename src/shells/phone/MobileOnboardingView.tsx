import { useEffect, useState } from "react";
import type { FC } from "react";
import { ArrowLeft, Check, Copy, ExternalLink, FileText, RefreshCw } from "lucide-react";
import { useGitHubSignIn } from "../../account/useGitHubSignIn";
import { useBackLayer } from "../../platform/backNavigation";

interface MobileOnboardingViewProps {
  isOpen: boolean;
  /** Called once an account is signed in; the host continues to naming or choosing a workspace. */
  onAuthenticated: () => void;
  onCancel: () => void;
}

/** How long the code is still good for. Read off the clock: timers barely run in the background. */
function useSecondsLeft(expiresAt: number | null): number {
  const read = () => (expiresAt ? Math.max(0, Math.round((expiresAt - Date.now()) / 1000)) : 0);
  const [seconds, setSeconds] = useState(read);
  useEffect(() => {
    setSeconds(read());
    const timer = setInterval(() => setSeconds(read()), 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt]);
  return seconds;
}

export const MobileOnboardingView: FC<MobileOnboardingViewProps> = ({ isOpen, onAuthenticated, onCancel }) => {
  useBackLayer(isOpen, onCancel);
  const signIn = useGitHubSignIn(isOpen, onAuthenticated);
  const { device, isStarting, copied } = signIn;
  const [copyFailed, setCopyFailed] = useState(false);
  const secondsLeft = useSecondsLeft(signIn.expiresAt);
  if (!isOpen) return null;

  const start = () => {
    setCopyFailed(false);
    void signIn.start();
  };
  const expired = !!device && !signIn.isWaiting;
  const error = signIn.error ?? (copyFailed ? "Couldn't copy automatically. Press and hold the code to copy it." : null);
  const errorBox = error && (
    <p role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-[14px] leading-relaxed text-red-300">
      {error}
    </p>
  );

  return (
    <div className="m-shell fixed inset-0 z-50 bg-page text-ink flex flex-col m-screen-in select-none">
      <div className="pt-safe shrink-0">
        <div className="h-14 px-1.5 flex items-center">
          {device && (
            <button
              type="button"
              aria-label="Back"
              onClick={signIn.cancel}
              className="w-11 h-11 rounded-full flex items-center justify-center text-soft active:bg-rule"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="min-h-full w-full max-w-md mx-auto px-6 pb-6 flex flex-col">
          {!device && (
            <>
              <div className="flex-1 flex flex-col justify-center py-8">
                <div className="w-14 h-14 rounded-2xl bg-sky-500/10 border border-sky-500/25 flex items-center justify-center">
                  <FileText className="w-7 h-7 text-sky-400" />
                </div>
                <h1 className="font-headline text-[32px] leading-[1.15] font-semibold text-ink-hi mt-6">
                  Notes that stay yours
                </h1>
                <p className="text-[16px] leading-relaxed text-soft mt-3">
                  Noetic keeps plain Markdown files on this device and backs them up privately to your own GitHub account, so they sync across your devices.
                </p>
              </div>
              <div className="space-y-3">
                {errorBox}
                <button
                  type="button"
                  onClick={start}
                  disabled={isStarting}
                  className="w-full h-[52px] rounded-xl bg-sky-500 text-on-accent text-[16px] font-semibold flex items-center justify-center gap-2 active:bg-sky-400 disabled:opacity-60"
                >
                  {isStarting && <RefreshCw className="w-4 h-4 animate-spin" />}
                  <span>{isStarting ? "Contacting GitHub…" : "Sign in with GitHub"}</span>
                </button>
                <button
                  type="button"
                  onClick={onCancel}
                  className="w-full h-12 text-[15px] font-medium text-soft active:text-ink-hi"
                >
                  Not now — keep notes on this device
                </button>
              </div>
            </>
          )}

          {device && (
            <div className="flex-1 flex flex-col pt-2">
              <h1 className="font-headline text-[26px] font-semibold text-ink-hi">Enter this code on GitHub</h1>
              <p className="text-[15px] leading-relaxed text-soft mt-2">
                Copy the code, open GitHub, and paste it there to approve Noetic. This screen continues by itself.
              </p>

              <div className="mt-6 rounded-2xl bg-leaf border border-rule p-5">
                <p
                  className={`font-mono text-[30px] font-semibold tracking-[0.18em] text-center select-all ${
                    expired ? "text-muted line-through" : "text-ink-hi"
                  }`}
                >
                  {device.user_code}
                </p>
                <button
                  type="button"
                  onClick={() => void signIn.copy().then((ok) => setCopyFailed(!ok))}
                  disabled={expired}
                  className="mt-4 w-full h-12 rounded-xl bg-rule text-ink-hi text-[15px] font-medium flex items-center justify-center gap-2 active:bg-rule-2 disabled:opacity-40"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? "Copied" : "Copy code"}</span>
                </button>
              </div>

              <a
                href={device.verification_uri}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  e.preventDefault();
                  signIn.openGitHub();
                }}
                className={`mt-3 w-full h-[52px] rounded-xl bg-sky-500 text-on-accent text-[16px] font-semibold flex items-center justify-center gap-2 active:bg-sky-400 ${
                  expired ? "pointer-events-none opacity-40" : ""
                }`}
              >
                <span>Open GitHub</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <div className="mt-5 space-y-3">
                {errorBox}
                {expired ? (
                  <button
                    type="button"
                    onClick={start}
                    disabled={isStarting}
                    className="w-full h-12 rounded-xl bg-leaf border border-rule-2 text-ink-hi text-[15px] font-medium active:bg-rule disabled:opacity-60"
                  >
                    Get a new code
                  </button>
                ) : (
                  <p className="flex items-center justify-center gap-2 text-[14px] text-soft" aria-live="polite">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>
                      Waiting for approval · code valid for {Math.floor(secondsLeft / 60)}:
                      {String(secondsLeft % 60).padStart(2, "0")}
                    </span>
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="pb-safe shrink-0" />
    </div>
  );
};
