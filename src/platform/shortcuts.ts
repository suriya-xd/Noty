const IS_MAC = /mac|iphone|ipad/i.test(navigator.platform);

/** What the main shortcut key is called here. */
export const MOD_LABEL = IS_MAC ? "⌘" : "Ctrl+";
export const SHIFT_LABEL = IS_MAC ? "⇧" : "Shift+";

/** Whether the keys pressed are Cmd (Mac) or Ctrl (elsewhere) with a letter. */
export const isShortcut = (e: KeyboardEvent, letter: string, shift = false): boolean =>
  (IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && e.shiftKey === shift && e.key.toLowerCase() === letter;
