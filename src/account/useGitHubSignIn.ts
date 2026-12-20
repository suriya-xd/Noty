import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "../lib/errorText";
import { useLatest } from "../lib/useLatest";
import { NoeticBridge, openExternal } from "../platform/noeticBridge";
import { GitHubService, pollDeviceFlow } from "./githubService";
import type { PendingSignIn } from "./githubService";

/**
 * Signing in with a one-time code that the user approves on GitHub, as every sign-in screen does it.
 * While the screen is open, a code that was waiting when a phone closed the app is picked up again;
 * closing the screen abandons it, so it can't finish a sign-in the user walked away from.
 *
 * @param copiesCode copy the code as it appears and again on the way to GitHub, ready to paste
 */
export function useGitHubSignIn(isOpen: boolean, onSignedIn: () => void, copiesCode = false) {
  const [waitingFor, setWaitingFor] = useState<PendingSignIn | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [isWaiting, setIsWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const signedIn = useLatest(onSignedIn);

  const stopPolling = useRef<() => void>(undefined);
  /** Counts attempts, so what an abandoned one still had under way can tell it is over. */
  const attempts = useRef(0);
  const stop = useCallback(() => {
    attempts.current++;
    stopPolling.current?.();
    stopPolling.current = undefined;
    setIsWaiting(false);
  }, []);

  const waitForApproval = useCallback(
    (pending: PendingSignIn) => {
      stop();
      const attempt = attempts.current;
      setWaitingFor(pending);
      setIsWaiting(true);
      stopPolling.current = pollDeviceFlow({
        deviceCode: pending.device.device_code,
        interval: pending.device.interval,
        expiresAt: pending.expiresAt,
        // Remembered with the pending sign-in, so a restarted app doesn't check too soon either.
        onIntervalChange: (seconds) => GitHubService.updatePendingSignInInterval(seconds),
        onApproved: async (token, grant) => {
          GitHubService.clearPendingSignIn();
          const user = await GitHubService.validateToken(token);
          if (attempt !== attempts.current) return;
          GitHubService.saveGitHubAuth(token, user, grant);
          setIsWaiting(false);
          setWaitingFor(null);
          signedIn.current();
        },
        onFailure: (message) => {
          GitHubService.clearPendingSignIn();
          setIsWaiting(false);
          setError(message);
        },
      });
    },
    [stop, signedIn]
  );

  const cancel = useCallback(() => {
    stop();
    GitHubService.clearPendingSignIn();
    setWaitingFor(null);
    setError(null);
  }, [stop]);

  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) {
      const pending = GitHubService.getPendingSignIn();
      if (pending) waitForApproval(pending);
    } else if (wasOpen.current) cancel();
    wasOpen.current = isOpen;
    return stop;
  }, [isOpen, waitForApproval, cancel, stop]);

  const device = waitingFor?.device ?? null;
  /** Copies the code; false when the clipboard can't be used. */
  const copy = async (code = device?.user_code ?? ""): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      return false;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
    return true;
  };

  return {
    /** The code to enter on GitHub; null until one was asked for. */
    device,
    expiresAt: waitingFor?.expiresAt ?? null,
    isStarting,
    isWaiting,
    error,
    copied,
    /** Asks GitHub for a code and starts waiting for its approval. */
    start: async (): Promise<void> => {
      stop();
      setError(null);
      setIsStarting(true);
      const attempt = attempts.current;
      try {
        const next = await NoeticBridge.startDeviceFlow();
        if (attempt !== attempts.current) return;
        waitForApproval(GitHubService.savePendingSignIn(next));
        if (copiesCode) void copy(next.user_code);
      } catch (err) {
        if (attempt === attempts.current) setError(errorText(err));
      } finally {
        setIsStarting(false);
      }
    },
    cancel,
    copy,
    openGitHub: () => {
      if (copiesCode) void copy();
      void openExternal(device?.verification_uri || "https://github.com/login/device");
    },
  };
}
