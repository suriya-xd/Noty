# Noetic (Noty)

**Local-first Markdown notes for desktop and Android, synced through your own private GitHub repository.**

Noetic is an Obsidian-style note-taking app built with **Tauri v2 (Rust) + React + CodeMirror 6**. Notes are plain Markdown files on your device. Sync is git under the hood, but the app never shows a repository, a branch or a commit. You see *workspaces* and a sync status, and it just works across Windows, macOS, Linux and Android.

![Tauri](https://img.shields.io/badge/Tauri_v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-000000?logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![ONNX Runtime](https://img.shields.io/badge/ONNX_Runtime-005CED?logo=onnx&logoColor=white)

## Highlights

- **Write in Markdown, see it rendered.** A CodeMirror 6 editor with Obsidian-style live preview, `[[wikilinks]]`, backlinks, tables, images, block drag-and-drop and tabs.
- **Search that lands on the spot.** Ranked (BM25) search over names and text with Cmd/Ctrl+Shift+F; a result opens at the matching passage, with find in note (Cmd/Ctrl+F) already filled in.
- **Canvas.** Infinite-canvas boards in the open [JSON Canvas](https://jsoncanvas.org/) format, synced card by card.
- **Automatic git sync, no git knowledge needed.** Sign in with GitHub once; the app creates a private `noetic-notes` repo and keeps it in sync in the background.
- **Real merging, not "last write wins".** Edits to different notes, or different lines of one note, combine automatically. True conflicts are marked and resolved in a side-by-side picker while everything else keeps syncing.
- **Workspaces.** Separate sets of notes (Personal, Work…) in one account, each a branch of the same repo.
- **Rough notes with on-device AI.** Jot something down fast, then file it later. A small embedding model (all-MiniLM-L6-v2, quantized, run with ONNX Runtime) suggests the 3 notes it most likely belongs to. Nothing leaves the device.
- **Android "Share to Noetic".** Text shared from any app lands in the inbox.
- **Works with your AI app, if you want.** An optional guide in Settings connects any AI app that supports GitHub and skills. The [Noetic skill](skills/noetic/SKILL.md) tells it to restructure your notes without changing your words.
- **An ecosystem.** My Android apps Crax (workouts) and Cents (expenses) write their reports into the same notes repo, so they show up in Noetic as ordinary linked notes.

## Architecture

One React app draws three layouts, picked by the kind of screen, over the same notes, sync and editor:

```
src/
 ├─ App.tsx           puts it together, and picks the layout
 ├─ shells/           phone/, tablet/ and desktop/: only what differs between them
 ├─ notes/            the open notes folder: files, order, pins, links between notes, search
 ├─ editor/ canvas/   the note editor and the boards
 ├─ sync/ account/    when and what to sync; sign-in and workspaces
 ├─ rough-notes/      the inbox, filing and suggestions
 ├─ ai-guide/         the guide to using the notes with an AI app
 ├─ android/          shared text and the home screen widgets
 ├─ ui/ lib/          shared pieces that know nothing of notes
 └─ platform/         the bridge to the backend, and the device
        │  commands (src/platform/noeticBridge.ts)
        ▼
src-tauri/src/        the backend in the apps (Rust)
 ├─ fs_engine.rs      notes folder, files, assets
 ├─ git_engine/       libgit2: workspaces, sync, held notes, status
 ├─ merge.rs          line-level and canvas-card merging
 ├─ github_auth.rs    GitHub device-flow sign-in, token refresh
 ├─ embeddings.rs     on-device ONNX embeddings + per-workspace vector index
 ├─ rough_notes.rs    the inbox's files
 └─ background.rs     the Android upload job
dev-server/           the same commands for the browser (`npm run dev`), with the git CLI
src-tauri/gen/android the Android app: widgets, shared text, the background job (Kotlin)
```

The full design (sync rules, conflict handling, recovery) is in [SPEC.md](SPEC.md). CI builds desktop and Android on every push, and tagged releases publish installers.

## How notes are stored and synced

- Notes are plain Markdown files in a folder on the device (`~/Noetic` on desktop).
- Signing in with GitHub creates one private repository named `noetic-notes` in the user's account. The app always uses that repository; there is nothing to choose.
- The repository's `main` branch is kept empty. Each **workspace** is a branch that starts from it, so one account can hold several separate sets of notes (for example Personal and Work).
- The first time a device signs in, the user names a workspace or opens an existing one. Workspaces are switched and added from the workspace menu in the top bar.
- **Syncing is automatic.** Your notes are uploaded when you leave a note, switch away from the app or its window, or stop typing for 5 minutes, and updates come in when you open the app, return to it or get back online. **Sync now** does it straight away. Commits waiting in other workspaces are uploaded too; their updates come in when you open them. Changes to different notes, or to different lines of one note, are combined (a canvas card by card). A note changed in the same place on both devices is marked: this device's version stays, everything else keeps syncing, and opening the mark lets you choose a version. An update to the note you have open waits for you to tap its banner. Switching workspaces saves the open one first.

## Rough notes

**Rough note** (top bar, or the button at the bottom of the phone screen) opens a blank page: just type. Rough notes stay on the device, in a separate inbox for each workspace (`.noetic/inbox/<workspace>/`, left out of git through the clone's own `.git/info/exclude`), and never sync. From the **Inbox**, **File** puts one into your notes: as a new note, appended to a note, or as a new note linked under one. The app suggests the 3 notes it most likely belongs to, using a small embedding model that runs on the device. A filed rough note can be undone until a sync has uploaded what it changed; then it is removed from the inbox. On Android, text shared from another app ("Share to Noetic") arrives in the inbox.

## Android widgets

Two home screen widgets: **Rough note** opens a small box over the home screen that saves straight into the open workspace's inbox, without starting the whole app; **Pinned notes** lists the open workspace's pinned notes, canvases and folders (pin them from an item's ⋯ menu), and a tap opens one in the app.

The interface says "workspace" and "sync"; repository and branch names do not appear in it.

## Development

```
npm install
npm run fetch:model    # the rough note suggestions model (about 23 MB), built into the app
npm run dev            # browser, backed by the Vite dev plugin (uses the git CLI and ~/Noetic)
npm run desktop:dev    # Tauri desktop app
npm run build
```

To install what the builds need first: `npm run setup:desktop` and `npm run setup:android` on Windows, `scripts/setup-toolchain.sh` on macOS and Linux.

Tests:

```
npm test                  # everything in tests/
npm test -- links         # only the files whose name contains "links"
cargo test --manifest-path src-tauri/Cargo.toml
python3 tests/check_words_test.py    # the word check in skills/noetic
```

A build without the model still works, with suggestions turned off; a release build stops with a message asking for it. Suggestions aren't available in the browser dev mode, where a note can be chosen by name instead.

Android builds: `scripts/build-android.sh` (or `npm run android:build` on Windows). They add ONNX Runtime's Android library to the app (`scripts/fetch-onnxruntime-android.mjs`, also run by `npm run android:init`). The APK is copied to `src-tauri/gen/android/app/build/outputs/noetic/Noetic-*.apk`.
