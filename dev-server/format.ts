import { git, refExists } from "./git";

/** The notes format this backend understands, as in src-tauri/src/git_engine/commit.rs. */
const FORMAT_VERSION = 1;

export const FORMAT_PATH = ".noetic/format.json";

/** Refuses to touch a workspace that a newer build has saved. */
export async function checkFormat(cwd: string, ref: string): Promise<void> {
  if (!(await refExists(cwd, `${ref}:${FORMAT_PATH}`))) return;
  const { stdout } = await git(["show", `${ref}:${FORMAT_PATH}`], cwd);
  if (JSON.parse(stdout).version > FORMAT_VERSION) {
    throw new Error("These notes were saved by a newer version of Noetic. Update the app on this device to keep syncing.");
  }
}
