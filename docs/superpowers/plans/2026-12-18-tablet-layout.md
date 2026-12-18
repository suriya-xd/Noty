# Tablet Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A third layout, "tablet", picked automatically on Android tablets in the existing app, with a touch-first three-pane (landscape) / drawer (portrait) shell.

**Architecture:** A pure `pickLayout()` replaces `phoneLayoutWanted()`; `App.tsx` holds `layout: "phone" | "tablet" | "desktop"` and renders a new `TabletShell` for tablets, reusing App's state, `Editor`, `CanvasView`, `InboxPage`, desktop modals and `describeSync`. Pure list/tree logic lives in `src/components/tablet/tabletModel.ts` with a tsx script test.

**Tech Stack:** React 19, Tailwind v4 semantic tokens (`src/index.css`), lucide-react, CodeMirror 6 (existing Editor), tsx script tests.

**Spec:** `docs/superpowers/specs/2026-12-18-tablet-layout-design.md`

## Global Constraints

- Same APK; no Rust, sync, merge or widget changes.
- Tablet = coarse pointer AND screen short side `>= 600` AND window width `>= 600`. Otherwise today's rules unchanged (`< 768` → phone; coarse and short side `< 500` → phone; else desktop).
- Landscape three-pane at window width `>= 1000px`: navigation ~280px, list ~340px, page the rest. Below 1000px: page full width + drawer (navigation 240px + list 320px).
- Touch targets `>= 44px`; no hover-only actions; `⋯` always visible on rows.
- Only semantic colour tokens (`bg-page`, `bg-leaf`, `text-ink`, ...) and the sync `TONE` recipe; note page inside `.m-paper`.
- `<html>` gets `t-theme` on tablet (and not `m-theme`).
- Visual treatment designed with the `design-taste-frontend` skill, inside the theme system in `docs/mobile-theme.md`.

## Review Focus

1. Rotating a tablet (portrait ↔ landscape) with a note open: the note stays open, unsaved text is not lost (Editor is not remounted by a layout change). Pinned in Task 3 Step 4 by keying Editor on `editorVersion` only.
2. Tablet in split-screen below 600px wide: falls back to the phone layout. Pinned in Task 1 test.
3. Phone in landscape (short side < 500, width ≥ 768): stays phone. Pinned in Task 1 test.
4. Deleting or renaming the open folder in the list pane: the list falls back to its nearest existing parent instead of showing an empty, broken folder. Pinned in Task 2 test (`listFolder` with a missing folder).
5. The Android back button with the drawer open closes the drawer first. Pinned in Task 3 Step 5 (manual check in the run step).

---

### Task 1: Layout picking

**Files:**
- Create: `src/utils/layoutMode.ts`
- Create: `scripts/test-layout-mode.ts`
- Modify: `src/App.tsx` (replace `phoneLayoutWanted` and `isMobile` state)
- Modify: `package.json` (add `"test:layout": "npx tsx ./scripts/test-layout-mode.ts"`)

**Interfaces:**
- Produces: `type LayoutMode = "phone" | "tablet" | "desktop"`; `pickLayout(v: { width: number; screenShort: number; coarse: boolean }): LayoutMode`; `currentLayout(): LayoutMode` (reads `window`).

- [ ] **Step 1: Write the failing test** `scripts/test-layout-mode.ts`:

```ts
assert.equal(pickLayout({ width: 1280, screenShort: 800, coarse: true }), "tablet");   // tablet landscape
assert.equal(pickLayout({ width: 800, screenShort: 800, coarse: true }), "tablet");    // tablet portrait
assert.equal(pickLayout({ width: 500, screenShort: 800, coarse: true }), "phone");     // split-screen
assert.equal(pickLayout({ width: 400, screenShort: 400, coarse: true }), "phone");     // phone portrait
assert.equal(pickLayout({ width: 880, screenShort: 400, coarse: true }), "phone");     // phone landscape
assert.equal(pickLayout({ width: 1280, screenShort: 800, coarse: false }), "desktop");
assert.equal(pickLayout({ width: 700, screenShort: 800, coarse: false }), "phone");    // narrow desktop window
assert.equal(pickLayout({ width: 900, screenShort: 550, coarse: true }), "desktop");   // unchanged in-between
```

- [ ] **Step 2: Run** `npm run test:layout` → FAIL (module not found).
- [ ] **Step 3: Implement** `pickLayout` and `currentLayout` in `src/utils/layoutMode.ts` (rules in Global Constraints, in that order).
- [ ] **Step 4: Run** `npm run test:layout` → exits 0.
- [ ] **Step 5: Wire App.tsx**: `const [layout, setLayout] = useState(currentLayout)`; resize handler sets it; `const isMobile = layout === "phone"`; the layout effect toggles `m-theme` for phone and `t-theme` for tablet. Tablet temporarily renders the desktop branch (Task 3 swaps it). Run `npx tsc --noEmit` → no errors.
- [ ] **Step 6: Commit** `feat: pick a tablet layout on Android tablets`.

### Task 2: Shared sync look and the tablet list model

**Files:**
- Create: `src/components/syncLook.ts` (move `SyncTone`, `SyncSummary`, `SYNC_LOOK`, `summarizeSync`, `TONE` out of `MobileShell.tsx`, exported; MobileShell imports them)
- Create: `src/components/tablet/tabletModel.ts`
- Create: `scripts/test-tablet-model.ts`; `package.json` `"test:tablet"`

**Interfaces:**
- Produces: `summarizeSync(status, problem): SyncSummary`, `TONE` (from `syncLook.ts`).
- Produces: `type Section = "home" | "notes" | "inbox"`; `topFolders(files: VaultEntry[]): VaultEntry[]` (directories at the root, assets folder excluded, sorted by name); `listFolder(files: VaultEntry[], folder: string): { folder: string; items: VaultEntry[] }` (direct children of `folder`, folders first then by name, assets excluded; if `folder` no longer exists, walk up to the nearest existing parent, `""` = root); `crumbs(path: string): { name: string; path: string }[]`.

- [ ] **Step 1: Write failing tests**: `topFolders` excludes files and the assets folder; `listFolder(files, "Work")` gives folders before notes; `listFolder(files, "Work/Gone")` returns `folder: "Work"`; `listFolder(files, "Nope/Deep")` returns `folder: ""`; `crumbs("Work/Plans/Q1.md")` names are `["Work", "Plans", "Q1"]`.
- [ ] **Step 2: Run** `npm run test:tablet` → FAIL.
- [ ] **Step 3: Implement** `tabletModel.ts` (reuse `isAssetPath` from `src/utils/assets.ts`; strip `.md`/`.canvas` in `crumbs`). Move the sync pieces into `syncLook.ts`.
- [ ] **Step 4: Run** `npm run test:tablet && npm run test:sync && npx tsc --noEmit` → all pass.
- [ ] **Step 5: Commit** `refactor: share the sync look; add the tablet list model`.

### Task 3: Tablet shell

**Files:**
- Create: `src/components/tablet/TabletShell.tsx` (shell, panes, drawer, focus mode)
- Create: `src/components/tablet/TabletNav.tsx`, `src/components/tablet/TabletList.tsx`, `src/components/tablet/TabletPage.tsx` (one region each)
- Modify: `src/App.tsx` (tablet branch), `src/index.css` (`html.t-theme` rules: editor padding/measure, press states)
- Modify: `docs/mobile-theme.md` (section on the tablet layout)

**Interfaces:**
- Consumes: `LayoutMode` (Task 1); `summarizeSync`, `TONE`, `listFolder`, `topFolders`, `crumbs`, `Section` (Task 2); `useQuickAccess`, `togglePin`, `isPinned` (`src/utils/quickAccess.ts`); `useSwipe` (`src/components/mobile/gestures.tsx`).
- Produces: `TabletShell: FC<TabletShellProps>` where `TabletShellProps = Omit<MobileShellProps, "onSimulateState" | "inboxTabRequest">` (export `MobileShellProps` from `MobileShell.tsx`). App passes the same values it passes `MobileShell`; `TabletPage` renders `Editor` / `CanvasView` itself from those props.

- [ ] **Step 1: Design pass.** Invoke `design-taste-frontend`; apply its rules inside the theme in `docs/mobile-theme.md` (tokens, Literata page type, Inter chrome, motion with `SETTLE_EASE`). Record decisions in the `docs/mobile-theme.md` tablet section.
- [ ] **Step 2: Build** the three regions per the spec's sketch: nav (workspace switcher, Home/Notes/Inbox with count, Pinned, Folders, Settings, Rough note button), list (Home: pins + recents; Notes: `listFolder` with back row, New note / New folder; Inbox: `inboxPage`), page (breadcrumb from `crumbs`, sync chip via `TONE`, Sync now, focus toggle, `⋯` menu: rename/pin/delete; `noteBanner`; Editor in `.m-paper` or CanvasView; empty state with Rough note / New note).
- [ ] **Step 3: Responsiveness**: `>= 1000px` three panes; focus mode collapses nav+list to a 64px rail, stored in `localStorage["noetic.tablet.focus"]`. `< 1000px`: drawer (nav 240 + list 320) from a menu button or left-edge swipe; opening a note closes it; open by default when no note is open.
- [ ] **Step 4: App wiring**: tablet branch renders `TabletShell`, desktop `ConflictResolverModal` and `OnboardingModal`; `RoughNotesScreen` gets `isMobile={false}` (centred dialog); toast uses the desktop pill. Editor keyed by `editorVersion` only so rotation does not remount it.
- [ ] **Step 5: Back button**: with the drawer open, Android back closes it (`useBackLayer(drawerOpen, closeDrawer)` from `src/utils/backNavigation.ts`; App must call `useBackNavigation()` for tablet as it does for phone).
- [ ] **Step 6: Verify**: `npx tsc --noEmit`, `npm run build`, all `npm run test:*` scripts pass; run `npm run dev` and check in a browser with touch emulation at 1280×800, 800×1280 and 500×800 (phone fallback), screenshot each.
- [ ] **Step 7: Commit** `feat: tablet layout`.
