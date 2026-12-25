# Noetic — Technical Specification & MVP Architecture

## 1. System Overview
Noetic is a cross-platform Markdown note-taking application (Windows, macOS, Linux, Android) built on **Tauri v2**, **React (Vite + Tailwind CSS)**, **CodeMirror 6**, and a **Rust (`git2`)** backend. One private GitHub repository per account (`noetic-notes`) is the single source of truth; see section 1.1.

### 1.1 Storage and Workspaces
- After sign-in the app finds or creates a private repository named `noetic-notes` in the user's account. The repository is fixed: the UI offers no way to pick or switch it.
- `main` holds a single empty commit and is never written to again.
- A **workspace** is a branch created from that empty commit and named by the user (spaces become dashes; `main` is reserved). The UI only ever says "workspace".
- The local notes folder is one clone. Switching workspace commits (and, when online, uploads) the open one, then checks out the other. Incoming updates don't block a switch; they are combined the next time that workspace is saved or synced.
- The first workspace created on a device adopts notes already in the folder; later workspaces start blank.
- Commands: `connect_vault` (link the folder, ensure `main`), `list_workspaces`, `create_workspace`, `switch_workspace`.

## 2. State
Edits are written to disk 500ms after typing stops, without committing. Git's working tree and commit pointers are the only record of what is synced.

- The backend works the state out from the working tree and the last fetched copy of the cloud; the UI refreshes it every 12 seconds without using the network.
- It reports one state for the workspace (clean or with edits, level with, behind or ahead of the cloud), counts, and for each note whether it is edited, new, not uploaded, waiting for an update or in conflict. What the user is shown of that is in 4.8.

## 3. Backend commands
The page reaches the backend only through `src/platform/noeticBridge.ts` and, for what needs the sign-in, `src/account/cloud.ts`. Two backends answer the same commands:

- `src-tauri/src/lib.rs` in the apps. The payloads are in `models.rs`; `src/platform/types.ts` mirrors them.
- `dev-server/commands.ts` in the browser, for development.

Every command takes the notes folder as `vault_path`, and other paths relative to it, with `/` between folders on every system.

---

## 4. Autosave and Autosync (steps 1 to 4 of 4.11 are built)
Decided 2026-11-25.

### 4.1 Saving and uploading
- Typing is still written to disk after 500ms. A commit, then an upload, happens **on leave**: closing a note, backgrounding or leaving the app, or switching workspace.
- A note left open is also committed and uploaded after **5 minutes without typing**. Switching to another app window counts as leaving.
- The commit comes first and works offline. Nothing is committed when nothing changed.
- A failed upload is retried on launch, on return and on reconnect. On Android a native **background job** also retries it when internet returns, even if the app is closed.
- Retries use increasing random delays and must be safe to repeat (a push may have succeeded without its reply arriving).
- The Android job (`SyncJobService.kt`, calling `src-tauri/src/background.rs`) is scheduled whenever the app leaves the screen and runs once the phone is online. It checks locally first and only syncs when something is waiting; Android retries it with growing delays after a connection failure. A refused sign-in or a newer notes format stops it until the app is opened. It does not survive a restart of the phone; the next launch uploads instead.
- `tauri android init` doesn't register services, so `scripts/patch-android-manifest.mjs` adds the job to the generated manifest (CI and `npm run android:init`).

### 4.2 Receiving
- The app fetches and combines on launch, on return (including returning to the app's window) and on reconnect. There is no interval polling.
- Commits waiting in **every** workspace are uploaded; updates are brought in only for the **open** one. A closed workspace that has diverged waits until it is opened.
- Opening another workspace counts as a launch: it is brought up to date.
- Returning within 15 seconds of the last sync doesn't check again, so quick window switches don't sync twice. Leaving syncs only when something is waiting to upload.
- Automatic syncs are quiet: they report new conflicts, notes that came back, a refused sign-in or an unexpected error once, and being offline only after a day. The pill always shows the state.
- Quitting the desktop app doesn't wait for an upload. Nothing is lost (typing is on disk within 500ms); it is committed and uploaded at the next launch.
- **Sync now** replaces the Save and Sync buttons: commit, fetch, combine, upload.

### 4.3 Combining
| Case | Result |
|---|---|
| Different files changed | Both kept |
| Markdown, different lines changed | Merged |
| Markdown, same lines changed | Conflict |
| Renamed on one device, edited on another | The edit follows the rename (by similarity; a heavy rewrite may leave two notes) |
| Deleted on one device, edited on another | The edited note is kept, with a short notice that it came back |
| Canvas | Merged by card and connection ID; conflict only if the same one changed on both |
| Image or other binary changed on both | Both kept, one named `(other device)` |

- Before an automatic merge rewrites a note, this device's version is kept locally so the merge can be undone from the app. The open note shows "Combined with changes from another device" with Undo and Keep; undo is offered only while the note is still as the merge left it.
- Neighbouring lines changed on both sides, with no unchanged line between them, count as the same lines (a conflict).
- Held notes and pre-merge versions are kept per workspace in `.git/noetic/held-<workspace>.json` and `merged-<workspace>.json`, so they never sync.
- A sync never forces a checkout, and commits made on a device are never dropped.

### 4.4 Conflicts
- This device's version stays on disk, the note gets a badge, and everything else keeps syncing. Tapping the badge opens the resolver; it never opens by itself.
- A conflicted note is **held**: the merge commit takes the cloud version of that path, and this device's version stays on disk and out of later commits until resolved. Uploading it would replace the other device's version unseen.
- Held versions are per workspace and survive a restart and a workspace switch.

### 4.5 The open note
- An incoming change to the open note shows an **"Updated on another device"** banner and is applied when tapped. Typing is not paused. A sync never rewrites the open note; one deleted on another device is still removed.
- Until then the note is held as in 4.4. Text typed meanwhile is merged with the update by the rules in 4.3, when the banner is tapped or the note is closed.

### 4.6 Recovery
- A list of deleted notes, read from the Git history on the device, can be restored offline.
- There is no per-note version history. The pre-merge version (4.3) is the only exception.

### 4.7 Large files and network use
- Large photos are compressed when added.
- Files over **25 MB** are left out of commits and marked "not synced". They are not tracked, so a workspace switch must put them aside and restore them, or they would appear in the next workspace.
- On Android, syncing uses any connection, but an upload with more than about **5 MB** of images waits for Wi-Fi. Notes in the same commits wait with it.

### 4.8 Status
- A pill shows Synced, Not uploaded (N), Updates (N), Offline, Conflict or Sign in needed. Sign-in and network problems are never shown as conflicts.
- Notes not yet uploaded, held notes and unsynced files are each marked in the list.
- A warning appears only after uploads have failed for a day.

### 4.9 Safety
- One queue runs every commit, fetch, merge, upload and workspace switch, one at a time. The Android job uses the same lock.
- A Git lock file left by a crash is removed by the next operation once it is over a minute old.
- Not built yet: a warning for names differing only by capital letters, which macOS usually treats as one file.

### 4.10 Rollout
- Every device is updated before autosync is turned on; builds from before commit `0435f5b` can drop local commits and can't be changed remotely.
- A format version is kept in `.noetic/format.json` in each workspace (`main` stays empty) and hidden from the notes list. A build that finds a newer version stops syncing and asks to be updated.

### 4.11 Build order
1. Sync queue, Sync now and status
2. Merging, held notes, conflict badges and the banner
3. Autosave and the launch/return/reconnect checks
4. Android background job
5. Deleted notes and large files

The version check (4.10) ships with step 1. Autosave is not turned on before step 2 is done.

The dev-server backend follows step 2 with git's own merge: it holds conflicts the same way, but merges a canvas by line, doesn't hold updates to the open note and can't undo merges.

---

## 5. Rough notes
Quick captures, filed into the notes later. Built from GitHub issues #1 to #7.

### 5.1 The inbox
- **Rough note** opens a blank page. Each rough note is saved as you type, as Markdown at `.noetic/inbox/<workspace>/<timestamp>.md` with frontmatter (`status: pending`, `created`). One inbox per workspace; a device with no workspace yet uses `_local`.
- The inbox never syncs: `/.noetic/inbox/` is added to `.git/info/exclude` (local to the clone, every workspace, never committed) when the folder is opened or connected. Only the inbox is excluded, because `.noetic/format.json` (4.10) sits next to it and must sync.
- Hidden folders are already left out of the notes list, so the inbox is not in the file tree, search, link targets, backlinks or the hierarchy.

### 5.2 Filing
- **File** opens the filing step: up to 3 suggested notes, a search for any note by name, and **New standalone note** (title from the first line, editable; a folder, default the top; a taken name gets " 2", " 3", ...).
- Content gets fixed formatting, never AI: whitespace is tidied, other bullet characters become `-`, and a paragraph of 2 or more short lines (60 characters or fewer, not running on with `,` or "and") becomes a list, after a lead-in line ending in `:`. Code is untouched. The words are never changed.
- **Append to X**: at the end of X, a blank line, `---`, `*YYYY-MM-DD HH:MM*`, a blank line, the content.
- **Link under X**: a child note in X's folder (title from the first line, numbered if taken) with `created:` frontmatter and the content, then `- [[Child]]` at the end of X, joining X's trailing list of links if it ends with one.
- Append or link is chosen by size: one paragraph with no headings, lists or code, 280 characters or fewer, is appended; anything else is linked. A toggle overrides it for one rough note.
- A filed rough note records `status: filed`, `filed_at`, `target`, `action`, `changed` (the notes it changed) and `undo` in its frontmatter, and is listed under "Filed — waiting to sync".

### 5.3 Clean-up and Undo
- After every sync (Sync now, the workspace switch's save, the Android background upload), a filed rough note is deleted when every file it changed is committed as it is on disk, the cloud has that same version, and none is held as a conflict. Otherwise it waits for the next sync.
- A changed file that was renamed or deleted first keeps the rough note, flagged (`flag: missing`); it can then be removed by hand. Later edits to filed content are not tracked.
- **Undo** before then deletes notes the filing created and removes text it added (only while that text is unchanged), and makes the rough note pending again.

### 5.4 Suggestions
- all-MiniLM-L6-v2 (quantized, 23 MB) runs in Rust with ONNX Runtime: linked into the desktop app, and loaded from `libonnxruntime.so` (shipped in the APK) on Android. The model is built into the app; `scripts/fetch-model.mjs` downloads it.
- One index per workspace in the app's data folder, never synced. Notes are chunked by heading section; a note is embedded again only when its content hash changes (after a save or a sync); a new model rebuilds it. Canvases, images, assets and the inbox are left out. Texts are embedded one at a time, so a vector never depends on what it was embedded with.
- A note's score is its best section across its own sections and its direct children's (links hierarchy); a child that matches better than its parent ranks above it. Below 0.3 similarity a suggestion is a "weak match"; when all are weak, New standalone note is highlighted. Each shows its place in the hierarchy.
- Each filing choice is logged in the app's data folder (rough note vector, chosen note, action) for later re-ranking.
- The macOS release is Apple Silicon only: there is no prebuilt ONNX Runtime to link for Intel Macs.

### 5.5 Share to Noetic (Android)
- The app is a share target for plain text. MainActivity queues shared text (at launch or while running) and the page takes it once the open workspace is known, making a pending rough note for each and opening the inbox.
- `scripts/patch-android-manifest.mjs` adds the share intent filter after `tauri android init`, as it does for the background job.

---

## 6. Android home screen widgets
- **Rough note**: tapping it opens a small native box over the home screen (QuickCaptureActivity.kt). Saving writes a pending rough note into the open workspace's inbox, in the same form as the app's. Leaving the box with text in it (Back, a tap outside, switching away) keeps the text, as the app keeps rough notes as they are typed; only Discard throws it away. Before the app has opened a notes folder, the widget opens the app instead.
- **Pinned notes**: a resizable list of the open workspace's pins (the dashboard's Pinned items) that still exist, with icons for notes, canvases and folders. A tap opens the note or canvas, or shows the folder in Notes; the title opens the app and the pen opens the rough note box.
- The widgets run without the app, so the page hands them what they show (`window.NoeticAndroid.updateWidgets`) whenever the notes folder, the workspace or its pins change, and MainActivity keeps it and redraws them. Taps come back through `takeOpenItem()`, as shared text does.
- Their layouts and texts live in `src-tauri/gen/android/app/src/main/res` under `noetic_` names, which `tauri android init` doesn't create, so they stay; `scripts/patch-android-manifest.mjs` registers them.

---

## 7. Search

### 7.1 What matches
- Words, ignoring case and accents, by their beginning: "conf" finds "conflict". There is no typo correction. Scripts written without spaces are matched character by character. Words that follow each other as in the query are one match.
- Ranking is BM25 (`src/notes/search/textSearch.ts`): what has more of the query's words comes first, then the higher score. A word itself counts more than a longer word starting with it.

### 7.2 Searching all notes
- Covers names, folder paths and text. A word in the name counts as four in the text. A name is also found by its middle, after the ranked results. Folders are found by name.
- Each result shows its best passage without Markdown. Opening it opens find in the note, at that passage. A result found only by its name just opens.
- Canvases are found by their cards, group labels and links, and just open. Rough notes in the inbox and the assets folder are left out.
- The index is in memory, fed by the same reads as the links index (`src/notes/readPages.ts`), so typing can be found before it is saved.
- Desktop: Cmd/Ctrl+Shift+F, or the box on the dashboard. Phone: the box in Notes. Tablet: the box above the index.

### 7.3 Find in note
- Cmd/Ctrl+F, or the search button (in the note's menu on the phone). It starts in the passage that ranks best, or at the selected text, and steps through the note from top to bottom, round the ends. Esc or Back closes it.
- The current match is selected, so its line shows its Markdown and a match in a link's address can be seen. In a table, the cell is marked instead.

---

## 8. AI apps
- Optional. Settings has a guide (`src/ai-guide`) to connecting an AI app: a privacy notice, then four steps. Noetic itself sends nothing to one and needs no server.
- The AI app works on the `noetic-notes` repository with GitHub's own tools, following the skill in `skills/noetic`: restructure notes without changing their words (checked by its script), create notes only when asked, and propose changes as a draft first. Noetic doesn't enforce this.
- A draft is a branch named `<workspace>-agent-draft`, or that and `-<number>`. It isn't listed as a workspace unless it is open, and a workspace can't be given such a name.
- Each release carries the skill as `noetic-skill.zip`, which the guide downloads.
