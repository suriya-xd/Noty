import { useEffect, useRef, useState } from "react";
import { errorText } from "../lib/errorText";
import type { Notes } from "../notes/useNotes";
import type { ShowToast } from "../ui/Toast";
import { GitHubService } from "./githubService";

/** Opens the notes on start-up, and leads from signing in to having a workspace open. */
export function useSession(notes: Notes, showToast: ShowToast) {
  const [isSignInOpen, setSignInOpen] = useState(false);
  const [isWorkspacesOpen, setWorkspacesOpen] = useState(false);
  /** The sign-in screen was opened because the saved sign-in lapsed, not for a new account. */
  const reSigningIn = useRef(false);

  useEffect(() => {
    void (async () => {
      try {
        const { info, status } = await notes.openVault();
        if (!info.remote_url) return setSignInOpen(true);
        // Signed in before, but setup stopped before a workspace was created or chosen.
        if (status?.branch === "") return setWorkspacesOpen(true);
        // A sign-in from before automatic renewal can't renew itself; if GitHub has already let it
        // lapse, ask once for a fresh one (which then never expires) instead of letting syncs fail.
        if ((await GitHubService.checkSignIn()) === "needs-sign-in") {
          reSigningIn.current = true;
          setSignInOpen(true);
          showToast("Sign in to GitHub once more to keep syncing. You won't be asked again.", "info");
        }
      } catch (err) {
        console.error("Startup failed:", err);
        showToast(`Noetic couldn't open your notes folder: ${errorText(err)}`, "error");
      }
    })();
    // Once, when the app starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    isSignInOpen,
    isWorkspacesOpen,
    openSignIn: () => setSignInOpen(true),
    closeSignIn: () => setSignInOpen(false),
    openWorkspaces: () => setWorkspacesOpen(true),
    closeWorkspaces: () => setWorkspacesOpen(false),
    signedIn: () => {
      setSignInOpen(false);
      if (reSigningIn.current) {
        // Same account, same storage: just carry on with the renewed sign-in.
        reSigningIn.current = false;
        showToast("Signed in. Saving and syncing are back on.", "success");
        void notes.refreshStatus();
      } else {
        setWorkspacesOpen(true);
      }
    },
    /** Signed out, or in to another account, from Settings: this device follows that account's storage. */
    accountChanged: async () => {
      if (GitHubService.getStoredGitHubAuth()) {
        try {
          const { current } = await GitHubService.setUpStorage(notes.vaultPath);
          if (!current) setWorkspacesOpen(true);
        } catch (err) {
          showToast(errorText(err), "error");
        }
      }
      await notes.refresh();
    },
  };
}
