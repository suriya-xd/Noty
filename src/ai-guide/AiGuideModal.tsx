import { useEffect, useRef, useState } from "react";
import type { FC, ReactNode } from "react";
import { Check, ChevronDown, Copy, ExternalLink, MessagesSquare, X } from "lucide-react";
import { useBackLayer } from "../platform/backNavigation";
import { openExternal } from "../platform/noeticBridge";
import { useEscapeKey } from "../ui/useEscapeKey";
import { AI_APPS, GUIDE_STEPS, savedStep } from "./guide";

interface AiGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** The notes are backed up to an account, which is where an AI app finds them. */
  isSignedIn: boolean;
  onSignIn: () => void;
}

/** Kept, so someone who went to another app for a step comes back to it even if the phone closed this one. */
const STEP_KEY = "noetic.aiGuideStep";

const secondary =
  "px-4 py-2 rounded-lg bg-rule hover:bg-rule-2 text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer";
const primary =
  "px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer";

/** Text to copy. It can be selected too, where the clipboard can't be used. */
const CopyBox: FC<{ label: string; value: string }> = ({ label, value }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="bg-leaf border border-rule-2 rounded-xl p-3 flex items-center gap-3">
      <span className="flex-1 min-w-0 text-sm text-white break-all select-text">{value}</span>
      <button type="button" onClick={() => void copy()} aria-label={`Copy: ${label}`} className={secondary}>
        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
};

const Fold: FC<{ title: string; children: ReactNode }> = ({ title, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="border border-rule-2 rounded-xl overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="w-full px-3 py-2.5 flex items-center gap-2 text-left text-xs font-medium text-zinc-300 hover:bg-leaf cursor-pointer"
      >
        <span className="flex-1">{title}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="px-3 pb-3 pt-1 space-y-3 text-sm leading-relaxed text-zinc-300">{children}</div>}
    </div>
  );
};

/** Walks someone through adding the Noetic skill to an AI app (guide.ts), after a privacy notice. */
export const AiGuideModal: FC<AiGuideModalProps> = ({ isOpen, onClose, isSignedIn, onSignIn }) => {
  useEscapeKey(isOpen, onClose);
  useBackLayer(isOpen, onClose);
  const [page, setPage] = useState(() => savedStep(localStorage.getItem(STEP_KEY)));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (isOpen) heading.current?.focus();
  }, [isOpen, page]);
  if (!isOpen) return null;

  const goTo = (next: number) => {
    localStorage.setItem(STEP_KEY, String(next));
    setPage(next);
  };
  const finish = () => {
    goTo(0);
    onClose();
  };
  // Signed out since: there is nothing for an AI app to find, so begin again.
  const step = isSignedIn && page > 0 ? GUIDE_STEPS[page - 1] : null;
  const isLast = page === GUIDE_STEPS.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Use your notes with an AI app"
      className="app-modal fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="app-modal-panel bg-page border border-rule-2 rounded-2xl shadow-2xl w-full max-w-lg text-zinc-100 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-rule-2 bg-leaf">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <MessagesSquare className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">Use your notes with an AI app</h2>
              <p className="text-xs text-zinc-400">{step ? `Step ${page} of ${GUIDE_STEPS.length}` : "Optional"}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 text-zinc-400 hover:text-white hover:bg-rule rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-sm leading-relaxed text-zinc-300">
          <h3 ref={heading} tabIndex={-1} style={{ outline: "none" }} className="text-base font-semibold text-white">
            {step ? step.title : "Before you start"}
          </h3>

          {!step && (
            <>
              <p>An AI app can find things in your notes, tidy them up, and write new ones when you ask.</p>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  <strong className="text-white">It can read your notes.</strong> What it reads is sent to the company that runs the AI
                  app. Noetic can't control what they do with it.
                </li>
                <li>
                  <strong className="text-white">It can make mistakes.</strong> It is told to keep your words as they are and to ask
                  before changing your notes, but Noetic can't make sure it does. Check what it shows you.
                </li>
                <li>
                  <strong className="text-white">It sees all your workspaces</strong>, but not your rough notes. Those stay on this
                  device.
                </li>
              </ul>
              <p>
                Your AI app has to be able to connect to GitHub, add skills and run code. Not all can, and some need a paid plan. Setting
                it up is easiest on a computer.
              </p>
              {!isSignedIn && <p className="text-white">First, sign in to Noetic with GitHub, so your notes are backed up there.</p>}
            </>
          )}

          {step?.text.map((line) => <p key={line}>{line}</p>)}
          {step?.copy && <CopyBox key={step.id} {...step.copy} />}
          {step?.open && (
            <button type="button" onClick={() => void openExternal(step.open!.url)} className={secondary}>
              <span>{step.open.label}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          {step &&
            AI_APPS.map(({ name, clicks }) => {
              const exact = clicks[step.id];
              return (
                exact && (
                  <Fold key={`${step.id}-${name}`} title={`Show me where in ${name}`}>
                    {exact.url && (
                      <button type="button" onClick={() => void openExternal(exact.url!)} className={secondary}>
                        <span>Open the page</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <ol className="list-decimal pl-5 space-y-1.5">
                      {exact.lines.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ol>
                  </Fold>
                )
              );
            })}
          {step?.trouble && (
            <Fold key={`${step.id}-trouble`} title={step.trouble.question}>
              <p>{step.trouble.answer}</p>
            </Fold>
          )}
          {step && isLast && (
            <Fold title="How do I stop it later?">
              <p>
                Remove GitHub from your AI app, then press Configure next to the app on GitHub and uninstall it. Your notes stay as they
                are.
              </p>
              <button type="button" onClick={() => void openExternal("https://github.com/settings/installations")} className={secondary}>
                <span>Open the list on GitHub</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </Fold>
          )}

          <div className="pt-2 flex justify-between gap-2">
            <button type="button" onClick={step ? () => goTo(page - 1) : onClose} className={secondary}>
              {step ? "Back" : "Not now"}
            </button>
            {step ? (
              <button type="button" onClick={isLast ? finish : () => goTo(page + 1)} className={primary}>
                {isLast ? "Finish" : "Done, next"}
              </button>
            ) : (
              <button type="button" onClick={isSignedIn ? () => goTo(1) : onSignIn} className={primary}>
                {isSignedIn ? "I understand, continue" : "Sign in with GitHub"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
