# Tablet layout — design

Date: 2026-12-18. Status: approved.

## Intent

Noetic should be comfortable to read and write in on an Android tablet. Today the one Android APK
gives a tablet the **desktop** layout (`phoneLayoutWanted()` in `src/App.tsx` only picks the phone
shell for a window under 768px or a touch screen whose short side is under 500px). The desktop
layout is built for a mouse: small targets, hover-only affordances, tabs and a dense tree. The tablet
deserves its own shell, designed for touch and for a large screen, inside the existing app.

## Goals

- A third layout, **tablet**, chosen automatically on Android tablets, in the same APK.
- Landscape: three regions side by side: navigation, note list, a wide note page.
- Portrait: the note page fills the screen; navigation slides in from the left edge.
- Touch first: 44px minimum targets, no hover-only actions, swipe to open/close the drawer.
- Same theme system as phone and desktop (`docs/mobile-theme.md`): graphite chrome, night-paper
  note page, the same accent meanings and sync `TONE` recipe.
- Same features reachable: workspaces, tree, pins/recents, Inbox and rough notes, sync status and
  Sync now, conflicts, settings, assets, canvases, image preview.

## Non-goals

- A separate app, package name or store listing.
- Changing the Rust core, sync, merging, or widgets.
- Redesigning the phone or desktop layouts.
- Multi-window / split-screen specific work beyond "the layout follows the window size".

## Anti-goals

- A stretched phone UI (single column with huge margins) or a shrunken desktop UI.
- Different colours or meanings from the phone/desktop app.
- Breaking the phone layout on phones held in landscape (short side < 500 stays phone).

## Constraints

- One React app, Tauri v2 webview. Layout is chosen in `App.tsx`; shared modals stay shared.
- Tests are `tsx` scripts in `scripts/` run by `npm run test:*`; pure logic gets a script test.
- Tailwind v4 with the semantic tokens in `src/index.css`; no raw hex in new UI.
- `lucide-react` is the icon set already in use; no new UI dependencies.

## Approaches considered

1. **Tablet layout inside the existing app (picked by the user).** New `TabletShell` component,
   selected by a pure `pickLayout()` function. Reuses App state, Editor, CanvasView, InboxPage and
   the shared modals. One build, widgets and sign-in shared.
2. Separate tablet app (own package id). Rejected by the user: second build/signing, widgets and
   sign-in not shared.
3. Make the desktop layout responsive to touch. Rejected: the desktop's tabs, tree and hover menus
   would need touch variants everywhere, and the desktop would carry tablet rules it never uses.

## Design

### Choosing the layout

`src/utils/layoutMode.ts` exports `pickLayout({ width, height, screenShort, coarse }): "phone" |
"tablet" | "desktop"`:

1. coarse pointer, screen short side `>= 600` and window width `>= 600` → **tablet**.
2. window width `< 768` → phone (includes a tablet in narrow split-screen).
3. coarse pointer and screen short side `< 500` → phone (a phone in either orientation).
4. otherwise → desktop.

Rules 2–4 are today's `phoneLayoutWanted()` unchanged, so phones and desktops behave as before.
`App.tsx` keeps one `layout` state instead of `isMobile`; `isMobile` becomes `layout === "phone"`.
`<html>` gets `m-theme` for phone and `t-theme` for tablet.

### Tablet shell (`src/components/tablet/TabletShell.tsx`)

Landscape (window width ≥ 1000px):

```
┌────────────┬──────────────────┬─────────────────────────────────────┐
│ Workspace ▾│ Folder title     │  ← breadcrumb        sync chip  ⋯  │
│            │ ──────────────── │                                     │
│ ◉ Home     │ Note A    2h     │        Note title (Literata)        │
│ ▢ Notes    │ Note B    1d     │        body on night paper,         │
│ ✉ Inbox  3 │ Canvas C         │        ~68ch reading width          │
│            │                  │                                     │
│ PINNED     │                  │                                     │
│  …         │                  │                                     │
│ FOLDERS    │                  │                                     │
│  …         │                  │                                     │
│ ⚙ Settings │  + New note      │                                     │
│ [Rough note]                  │                                     │
└────────────┴──────────────────┴─────────────────────────────────────┘
```

- **Navigation pane** (~280px, graphite): workspace switcher, Home / Notes / Inbox (with count),
  pinned items, top-level folders, Settings, and a full-width Rough note button.
- **List pane** (~340px, `leaf`): items in the selected folder (or Home: pins + recents; Inbox: the
  InboxPage). Folders drill in with a back row. New note / New folder at the bottom.
- **Page** (rest, `.m-paper`): header with breadcrumb, sync chip (TONE recipe), Sync now, a focus
  toggle and an overflow menu (rename, pin, delete). Editor or CanvasView below; NoteSyncBanner on
  top. With no note open: a quiet empty page with Rough note / New note.
- **Focus mode**: the toggle collapses navigation and list to a 64px rail (icons only); the page
  widens. Remembered in localStorage.

Portrait (or width < 1000px):

- The page fills the window. The header gets a menu button; swiping from the left edge or tapping it
  slides in a drawer holding navigation + list side by side (navigation 240px, list 320px), over a
  dimmed backdrop. Picking a note closes the drawer. With no note open the drawer starts open.

### Touch rules

44px minimum targets, visible press states (no hover-only actions), `⋯` buttons always visible on
rows, long-press on a row opens the same menu. The note page uses the phone's serif editor padding
scaled up. Safe-area insets respected.

### What is reused

App state and handlers (same props shape as `MobileShell`), `Editor`, `CanvasView`, `InboxPage`,
`NoteSyncBanner`, `RoughNotesScreen` (shown as a centred dialog, not full-screen), shared modals,
`describeSync` from `src/utils/syncStatus.ts`, `useQuickAccess`, `gestures.tsx` swipe helpers.
Sign-in and conflicts use the desktop `OnboardingModal` / `ConflictResolverModal` (they fit a
tablet screen); toasts use the desktop bottom pill.

## Left to the builder

Exact visual treatment (type scale, spacing, motion, empty states) is designed with the
design-taste-frontend skill within the theme system. Pane widths may be tuned. Whether the sync
TONE table is extracted to a shared module or duplicated is the builder's call (extract preferred).
