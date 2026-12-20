import { nameOf, titleOf } from "./paths";

/** What to ask before deleting a note, canvas or folder. */
export const deleteQuestion = (path: string, isFolder: boolean): { title: string; message: string } => ({
  title: isFolder ? `Delete folder “${nameOf(path)}”?` : `Delete “${titleOf(path)}”?`,
  message: `${
    isFolder ? "The folder and everything inside it" : "It"
  } will be removed from this device, and from your other devices with the next sync.`,
});
