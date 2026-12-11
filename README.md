# Noetic

Local-first Markdown notes for desktop (Windows, macOS, Linux) and Android, built with Tauri v2, React and CodeMirror 6.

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

Tests:

```
npm run test:workspaces   # workspace flow against a throwaway local repository
npm run test:auth         # sign-in polling
npm run test:wikilinks
npm run test:canvas
npm run test:blocks
npm run test:rough        # rough notes: formatting, filing, undo, suggestions ranking
npm run test:widgets      # what the Android pinned notes widget lists
```

A build without the model still works, with suggestions turned off; a release build stops with a message asking for it. Suggestions aren't available in the browser dev mode, where a note can be chosen by name instead.

Android builds: `scripts/build-android.sh` (or `npm run android:build` on Windows). They add ONNX Runtime's Android library to the app (`scripts/fetch-onnxruntime-android.mjs`, also run by `npm run android:init`). The APK is copied to `src-tauri/gen/android/app/build/outputs/noetic/Noetic-*.apk`.
