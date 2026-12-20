import { useEffect, useRef, useState } from "react";
import { Cloud } from "../account/cloud";
import { isSignInRefused } from "../account/githubService";
import { errorText } from "../lib/errorText";
import { useLatest } from "../lib/useLatest";
import { flushPendingEdits } from "../notes/pendingEdits";
import type { Notes } from "../notes/useNotes";
import { NoeticBridge } from "../platform/noeticBridge";
import type { ConflictFile, ConflictResolution } from "../platform/types";
import type { ShowToast } from "../ui/Toast";
import { summarizeSync } from "./syncLook";
import { IDLE_SYNC_MS, LEAVING, failingForADay, hasWaitingUploads, loadProblem, mayAutoSync, problemFrom, storeProblem, worthSaying } from "./syncStatus";
import type { SyncProblem, SyncReason } from "./syncStatus";

/**
 * Keeps the notes in step with the cloud: commits, brings in updates from other devices, combines
 * and uploads, when asked and by itself (SPEC 4.1, 4.2). Typing isn't paused: the open note is
 * never changed by a sync, an update to it waits for its banner.
 *
 * @param paused no automatic syncing, while the sign-in screen is up
 */
export function useSync(notes: Notes, { showToast, paused }: { showToast: ShowToast; paused: boolean }) {
  const { vaultPath, status, statusRef, openPath, openPathRef, changeOnDisk } = notes;
  const [busy, setBusy] = useState(false);
  /** An automatic sync is running: the sync button spins, nothing else is blocked. */
  const [inBackground, setInBackground] = useState(false);
  /** Why the last sync didn't get through; null once one does. */
  const [problem, setProblemState] = useState<SyncProblem | null>(loadProblem);
  const problemRef = useRef(problem);
  const setProblem = (next: SyncProblem | null) => {
    problemRef.current = next;
    setProblemState(next);
    storeProblem(next);
  };
  /** Counts finished syncs, which may have changed notes and deleted uploaded rough notes. */
  const [finished, setFinished] = useState(0);
  /** The notes shown in the version chooser; null while it is closed. */
  const [conflicts, setConflicts] = useState<ConflictFile[] | null>(null);

  /** A sync is running. A request meanwhile runs once after it, since it may have new edits. */
  const running = useRef(false);
  const queued = useRef<SyncReason | null>(null);
  const lastSyncAt = useRef(0);
  /** Notes waiting for a choice after the last sync, so an automatic sync only mentions new ones. */
  const knownConflicts = useRef(0);
  const warnedOverdue = useRef(false);

  const showNotices = (notices: string[]) => {
    if (notices.length > 0) showToast(notices.join(" "), "info");
  };

  const reportFailure = (err: unknown, manual: boolean) => {
    const message = errorText(err);
    if (!statusRef.current?.remote_url || !statusRef.current.branch) {
      if (manual) showToast(message, "error");
      return;
    }
    const previous = problemRef.current;
    const next = problemFrom(message, isSignInRefused(err), previous);
    setProblem(next);
    const overdue = failingForADay(next);
    if (manual) {
      showToast(overdue ? `${message} Nothing has been uploaded for over a day.` : message, "error");
    } else if (overdue && !warnedOverdue.current) {
      // Offline now and then is normal; only a day of it is worth interrupting for.
      warnedOverdue.current = true;
      showToast(`Nothing has been uploaded for over a day. ${message}`, "error");
    } else if (worthSaying(next, previous)) {
      showToast(message, "error");
    }
  };

  const sync = async (reason: SyncReason) => {
    if (running.current) {
      if (reason === "manual" || !queued.current) queued.current = reason;
      return;
    }
    const manual = reason === "manual";
    const setWorking = manual ? setBusy : setInBackground;
    running.current = true;
    setWorking(true);
    try {
      const result = await changeOnDisk(false, () => Cloud.syncNow(vaultPath, openPathRef.current));
      // Reaching the cloud is what counts here: a conflict is not a connection problem.
      setProblem(null);
      warnedOverdue.current = false;
      const waiting = result.conflicts.length;
      if (manual) showToast(result.message, waiting > 0 ? "info" : "success");
      else if (waiting > knownConflicts.current) showToast(result.message, "info");
      knownConflicts.current = waiting;
      showNotices(result.notices);
    } catch (err) {
      reportFailure(err, manual);
    } finally {
      running.current = false;
      lastSyncAt.current = Date.now();
      setFinished((n) => n + 1);
      setWorking(false);
      const next = queued.current;
      queued.current = null;
      // An automatic one checks again whether it is still needed (two leave events, say).
      if (next) void (next === "manual" ? sync(next) : autoSyncRef.current(next));
    }
  };
  const syncNow = () => sync("manual");

  const idleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const autoSync = async (reason: SyncReason) => {
    if (paused || !mayAutoSync(reason, statusRef.current, problemRef.current, lastSyncAt.current)) return;
    if (LEAVING.has(reason)) {
      clearTimeout(idleTimer.current);
      await flushPendingEdits();
      if (!hasWaitingUploads(await NoeticBridge.getRepoStatus(vaultPath).catch(() => null))) return;
    }
    await sync(reason);
  };
  const autoSyncRef = useLatest(autoSync);

  // A note left open is uploaded some time after the last edit.
  useEffect(() => {
    if (notes.saves === 0) return;
    idleTimer.current = setTimeout(() => void autoSyncRef.current("idle"), IDLE_SYNC_MS);
    return () => clearTimeout(idleTimer.current);
  }, [notes.saves, autoSyncRef]);

  // On launch, and whenever another workspace is opened: bring it up to date.
  const cloudWorkspace = status?.remote_url && status.branch ? `${vaultPath}:${status.branch}` : "";
  useEffect(() => {
    if (cloudWorkspace) void autoSyncRef.current("launch");
  }, [cloudWorkspace, autoSyncRef]);

  useEffect(() => {
    const onVisibility = () => void autoSyncRef.current(document.hidden ? "leave" : "return");
    const onBlur = () => void autoSyncRef.current("leave");
    const onFocus = () => void autoSyncRef.current("return");
    const onOnline = () => void autoSyncRef.current("reconnect");
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
    };
  }, [autoSyncRef]);

  /** Opens the version chooser on the notes waiting for a choice (`path`: just that one). */
  const openConflicts = async (path?: string) => {
    try {
      await flushPendingEdits();
      const all = await NoeticBridge.getConflicts(vaultPath);
      const shown = path ? all.filter((c) => c.path === path) : all;
      if (shown.length > 0) return setConflicts(shown);
      showToast("Nothing needs a choice any more.", "info");
      await notes.refreshStatus();
    } catch (err) {
      showToast(`Couldn't open the conflict: ${errorText(err)}`, "error");
    }
  };

  const resolveConflicts = async (resolutions: ConflictResolution[]) => {
    // Tied to the versions that were shown, so a newer one is never replaced unseen.
    const shown = new Map(conflicts?.map((c) => [c.path, c.remote_id]));
    const tied = resolutions.map((r) => ({ ...r, remote_id: shown.get(r.path) }));
    setBusy(true);
    try {
      await changeOnDisk(true, () => NoeticBridge.resolveConflicts(vaultPath, tied));
      setConflicts(null);
      await syncNow();
    } catch (err) {
      showToast(errorText(err), "error");
      setConflicts(null);
    } finally {
      setBusy(false);
    }
  };

  /** Brings a waiting update into a note, merged with what was typed meanwhile. */
  const applyUpdate = async (path: string) => {
    try {
      const result = await changeOnDisk(path === openPathRef.current, () => NoeticBridge.applyUpdate(vaultPath, path));
      if (!result.success) showToast(result.message, "info");
      showNotices(result.notices);
    } catch (err) {
      showToast(`Couldn't bring in the update: ${errorText(err)}`, "error");
    }
  };

  /** After an automatic merge: put back this device's version (`undo`), or keep the merge. */
  const settleMerge = async (path: string, undo: boolean) => {
    try {
      await changeOnDisk(undo, () => NoeticBridge.settleMerge(vaultPath, path, undo));
    } catch (err) {
      showToast(errorText(err), "error");
    }
  };

  // Leaving a note brings in the update that waited for it, then syncs.
  const leaveNote = useLatest(async (path: string) => {
    if (statusRef.current?.files.some((f) => f.path === path && f.update_waiting)) await applyUpdate(path);
    await autoSyncRef.current("note-closed");
  });
  useEffect(() => {
    if (!openPath) return;
    return () => void leaveNote.current(openPath);
  }, [openPath, leaveNote]);

  return {
    /** The one thing to tell the user about syncing, with the action that answers it. */
    summary: summarizeSync(status, problem),
    /** Something the user asked for is running. */
    busy,
    /** Any sync is running. */
    working: busy || inBackground,
    finished,
    conflicts,
    syncNow,
    openConflicts,
    closeConflicts: () => setConflicts(null),
    resolveConflicts,
    applyUpdate,
    settleMerge,
    /** The sign-in works again. */
    signedIn: () => {
      if (problemRef.current?.kind === "sign-in") setProblem(null);
    },
  };
}

export type Sync = ReturnType<typeof useSync>;
