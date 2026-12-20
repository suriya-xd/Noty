import { useEffect, useState } from "react";
import { errorText } from "../lib/errorText";
import { useLatest } from "../lib/useLatest";
import { plural } from "../lib/plural";
import { useQuickAccess } from "../notes/quickAccess";
import type { Notes } from "../notes/useNotes";
import { inboxFolder } from "../rough-notes/roughNotes";
import type { RoughNotes } from "../rough-notes/useRoughNotes";
import type { ShowToast } from "../ui/Toast";
import { androidApp, collectFromAndroid, onAppShown } from "../platform/android";
import { pushWidgetState, takeSharedTexts, widgetItems } from "./androidHandoff";

/**
 * What the Android app adds around the page: text shared from other apps and the home screen
 * widgets. Does nothing elsewhere.
 *
 * @param ready the notes are listed
 * @returns the folder to show after a tap in the gallery widget; a new object on each tap
 */
export function useAndroidApp(
  notes: Notes,
  rough: RoughNotes,
  { ready, openInbox, closeRoughNotes, showToast }: {
    ready: boolean;
    openInbox: () => void;
    closeRoughNotes: () => void;
    showToast: ShowToast;
  }
): { path: string } | null {
  const { vaultPath, workspace, kinds, filesRef } = notes;
  const active = ready && androidApp() !== undefined;
  const [folder, setFolder] = useState<{ path: string } | null>(null);

  const keepShared = useLatest(async () => {
    const texts = takeSharedTexts();
    if (texts.length === 0) return;
    try {
      await rough.add(texts);
      openInbox();
      showToast(`${texts.length === 1 ? "Shared text" : plural(texts.length, "shared text")} added to your inbox.`, "success");
    } catch (err) {
      showToast(`Couldn't keep the shared text: ${errorText(err)}`, "error");
    }
  });
  useEffect(() => {
    if (active) return collectFromAndroid("noetic-shared-text", () => void keepShared.current());
  }, [active, keepShared]);

  const showTapped = useLatest(() => {
    const path = androidApp()?.takeOpenItem();
    if (!path) return;
    const entry = filesRef.current.find((f) => f.path === path);
    if (!entry) return showToast("That pinned item isn't in this workspace any more.", "info");
    closeRoughNotes();
    if (!entry.is_directory) return void notes.openNote(path);
    notes.closeNote();
    setFolder({ path });
  });
  useEffect(() => {
    if (active) return collectFromAndroid("noetic-open-item", () => showTapped.current());
  }, [active, showTapped]);

  // The gallery widget lists this workspace's pins, and the rough note widget writes into its inbox.
  const { pins } = useQuickAccess();
  useEffect(() => {
    if (!active) return;
    pushWidgetState({ vault: vaultPath, workspace, inbox: inboxFolder(workspace), items: widgetItems(pins, kinds) });
  }, [active, vaultPath, workspace, pins, kinds]);

  // It writes while the app is closed or in the background.
  useEffect(() => {
    if (active) return onAppShown(() => void rough.refresh());
  }, [active, rough.refresh]);

  return folder;
}
