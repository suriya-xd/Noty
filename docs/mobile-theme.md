# Theme (desktop and phone)

The app's look, on phone and desktop alike: **graphite chrome** around a **night-paper note page**.
This document describes how the theme is applied, its colour tokens, type, texture, motion and touch
rules, and how to use them when building UI. The desktop shares the palette, the paper, the type
and the motion; only the touch rules (section 7) and a few sizes are the phone's alone.

Source of truth: `src/index.css` (tokens and rules), `src/fonts.css` (bundled fonts),
`src/App.tsx` (switching). If this document and the CSS disagree, the CSS wins: update this file.

## 1. How the theme is applied

`App.tsx` picks one of three layouts with `pickLayout()` (`src/utils/layoutMode.ts`), in this order:

- **tablet**: a coarse pointer (touch), a screen whose short side is at least 600px, and a window
  at least 600px wide;
- **phone**: the window is narrower than 768px, or a coarse pointer and a screen short side under
  500px (a phone in either orientation);
- **desktop**: everything else.

For the phone, `App.tsx` adds the class `m-theme` to `<html>`. `m-theme` no longer changes colours:
it switches the phone-only rules (sheets, serif editor padding, touch sizes, the longer popover
drop). For the tablet it adds `t-theme` (section 8). `<meta name="theme-color">` is `#101113` on all, so the system bars match the chrome.

The theme works in two layers:

| Scope | Selector | What it is |
| --- | --- | --- |
| Chrome | `@theme static` (the defaults) | Neutral graphite, with Tailwind's saturated accents left untouched |
| Note page | `.m-paper` | Warm "night paper": brown-black page, old-paper text, re-tinted accents |

`.m-paper` wraps the note editor in `MobileShell.tsx` and in `App.tsx` on desktop (not for
canvases), and the writing area in `RoughNotesScreen.tsx`. Anything inside it gets the paper palette. Anything outside keeps the
graphite chrome.

## 2. Colour tokens

All UI colour goes through semantic tokens declared in `@theme static` in `index.css`. Tailwind
turns them into utilities (`bg-page`, `bg-leaf`, `text-ink`, `border-rule`, ...). Use these
utilities, not raw hex values, so that each layer can repaint them. `static` keeps every variable in
the output, because the CodeMirror themes read them from JavaScript as `var(--color-*)`.

### Surface and text scale

| Token | Role | Chrome | Night paper |
| --- | --- | --- | --- |
| `page` | App/page background | `#101113` | `#15130f` |
| `leaf` | Raised surface (sheets, cards) | `#18191c` | `#1d1a15` |
| `leaf-2` | Surface above a leaf, selected rows | `#1f2024` | `#24201a` |
| `rule` | Dividers, pressed fills, secondary buttons | `#27292e` | `#2b271f` |
| `rule-2` | Borders, grabbers, pressed secondary buttons | `#35383e` | `#3a3428` |
| `faint` | Barely-there text and icons | `#52565e` | `#5a5242` |
| `muted` | Placeholders, tertiary text | `#7d828b` | `#8a806c` |
| `soft` | Secondary text, idle icons | `#a0a5ad` | `#a89e89` |
| `ink-2` | Body text, slightly dimmed | `#d1d4d9` | `#cdc4b1` |
| `ink` | Body text | `#e8eaed` | `#e4dccb` |
| `ink-hi` | Titles, emphasised text | `#f6f7f8` | `#efe8d9` |
| `on-accent` | Text on an accent fill | `#04121d` | `#11151b` |

The chrome is a neutral graphite with no colour cast, on desktop and phone. (The desktop once had
a blue-cast palette of its own; it was retired so both read as one app.)

### Accents and what they mean

The chrome uses Tailwind's default palette at full saturation, so icons and status colours stay
bright. Each hue has one job:

| Hue | Meaning in the phone UI |
| --- | --- |
| `sky` | Primary actions, focus ring (`sky-400`), info sync state, "updated on another device" |
| `amber` | Folders, edited or not yet uploaded, warnings |
| `purple` | Canvases, "ahead" sync state |
| `emerald` | In sync / OK, new files |
| `red` | Destructive actions (`bg-red-500/90` confirm buttons), validation errors |
| `orange` | Sync conflicts (`bg-orange-500` with an `orange-500/30` ring) |

Sync status follows the `TONE` map in `MobileShell.tsx`:
`text-<hue>-400`, a `bg-<hue>-400` dot, a `bg-<hue>-500/10 border-<hue>-500/25 text-<hue>-300` chip.
Copy that recipe for new status chips.

### Night paper re-tints

Inside `.m-paper` the page is meant to read like a notebook under a desk lamp: a blue-light filter
for reading and writing. So that nothing in a note glares, the named accents are swapped for muted,
warm versions:

| Hue overridden | Becomes | Values |
| --- | --- | --- |
| `sky-200…600`, `sky-950` | Blue-black fountain-pen ink | `#d3e0ee`, `#b7cae0`, `#9ab4d4`, `#829fc6`, `#6886ae`, `#19202b` |
| `amber-300…500` | Kraft paper | `#e6c690`, `#d8ae69`, `#c69a52` |
| `purple-200…500` | Sage (replaces violet) | `#d5e0d1`, `#bacdb4`, `#a0b99a`, `#88a481` |
| `emerald-300…500`, `emerald-950` | Soft green | `#b6d4a9`, `#9cc28e`, `#82ae73`, `#172012` |
| `red-400`, `red-500`, `red-950` | Terracotta | `#e2937f`, `#cf705c`, `#2b1611` |
| `orange-500` | Burnt orange | `#d98a4e` |

A `sky-500` button keeps its class whether it is on the chrome or on the paper. Only its colour
changes.

### Markdown text tokens (`--md-*`)

The editor themes (`obsidianLivePreview.ts`, `Editor.tsx`, `inlineTitle.ts`, `markdownTables.ts`,
`blockDrag.ts`) read `--md-*` variables and fall back to saturated colours when they are not set
(a canvas card's editor, which sits on the chrome). Only night paper sets them. Notes are
set "in ink rather than colour": headings stand apart by size and weight, links by ink.

| Variable | Used for | Night paper |
| --- | --- | --- |
| `--md-strong` | Bold, H1 | `#f3ecdd` |
| `--md-h2` / `--md-h3` / `--md-h4` | Headings | `#ece4d3` / `#ddd3be` / `#cfc5b0` |
| `--md-text-2` | Secondary text | `#ddd5c4` |
| `--md-dim` / `--md-dimmer` | Markup, struck-through, dashed underlines | `#9d937f` / `#6f6654` |
| `--md-quote` | Blockquote text | `#cbc2ae` |
| `--md-accent` | Caret, quote bar, checkbox border | `#9ab4d4` |
| `--md-accent-2` | Inline code and code block text, link hover | `#d3b27e` |
| `--md-link` / `--md-link-hover` | Links | `#9ab4d4` / `#b7cae0` |
| `--md-check` | Ticked checkbox fill | `#6886ae` |
| `--md-atom` | Syntax atoms | `#c7a77a` |
| `--md-title-weight` | Inline note title weight | `700` (desktop falls back to `800`) |

## 3. Typography

Fonts are bundled from `@fontsource-variable/*` (`src/fonts.css`), not loaded from Google Fonts, so
the first paint does not wait for the network and works offline.

| Family | Where |
| --- | --- |
| **Inter** | UI chrome: lists, buttons, sheets, sidebar, tabs |
| **Literata** | Note text in the editor (desktop and phone), and every `.font-headline` heading. Also opt-in via `.font-serif-page`. Optical sizing on, `letter-spacing: -0.005em` |
| **JetBrains Mono** | Inline code and code blocks in the editor, file suffixes |

Outfit, the desktop's old heading face, is gone.

Editor type on phones (`.m-shell .cm-editor`):

- body 17px, line height 1.72
- H1/H2 weight 700, H3/H4 weight 650 (a step lighter than desktop, because a serif carries weight
  well)
- content padding `18px 22px 120px 30px`, which leaves room for the margin line and the bottom
  toolbar

Editor type on desktop (`html:not(.m-theme) .m-paper .cm-editor`): the same 17px / 1.72 serif and
heading weights, in a 780px column (about 70 characters) with padding `36px 40px 160px 52px` and
the margin line 30px from the column's left edge.

UI type sizes used across the phone shell: 15px for row labels and buttons, 13px for hints and subtitles,
19px semibold `font-headline` for sheet titles. Inputs are always 16px so iOS does not zoom on
focus.

## 4. Paper texture

Two details make the note page read as paper rather than glass:

- **Grain**: `html.m-theme .m-paper::after` lays an SVG fractal-noise texture over the page at 5%
  opacity with `mix-blend-mode: soft-light`. It never moves and ignores touches
  (`pointer-events: none`). It is only on the page: over the chrome it greyed every colour.
- **Margin line**: the editor content has a 1px terracotta rule (`rgba(196, 112, 92, 0.22)`) 16px
  from the left edge (30px on desktop), like a notebook's margin.
- **Active line**: a 4% wash of the ink colour, never a cool grey.

For lists, `.m-ruled` draws a 1px `rule`-coloured line between children (inset box-shadow), like
the lines on a notebook page.

## 5. Shape and elevation

- Bottom sheets (`Sheet` in `mobileUi.tsx`): `bg-leaf`, `border-t border-rule-2`, `rounded-t-[28px]`,
  shadow `0 -16px 48px rgba(0,0,0,0.5)`, max height 85dvh, a 40×4px `bg-rule-2` grabber.
- Shared desktop modals become bottom sheets under 768px (`.app-modal-panel`): 24px top radius,
  92dvh max height.
- Buttons and inputs: `rounded-xl`, height 48px (`h-12`). Sheet action rows are at least 52px tall.
- Primary button: `bg-sky-500 text-on-accent font-semibold`, pressed `bg-sky-400`.
  Secondary: `bg-rule text-ink`, pressed `bg-rule-2`. Destructive: `bg-red-500/90 text-white`.
- Pressed states change the fill (`active:bg-rule`), never use a hover tint. Touch screens have no
  hover. On desktop, hover may tint the fill as well.
- Desktop dialogs (`dialogs.tsx`): `rounded-2xl` `bg-leaf` panel, a 17px `font-headline` title,
  `h-9 rounded-xl` buttons in the same three tones, each with `.m-press`.

## 6. Motion

Rule: **everything moves, nothing fades**, on desktop as on the phone. Screens slide in from the side
they are swiped back to, sheets rise from the edge they are pulled down to, menus drop from what
opened them and dialogs rise into place. Gestures set position from script
(`gestures.tsx`). The keyframes only cover the first frames of something opened by a tap.

All of it shares one easing, `--m-settle: cubic-bezier(0.22, 1, 0.36, 1)` (declared on `:root`), a
fast start that settles gently once the finger or pointer lets go.

| Class | Motion | Duration |
| --- | --- | --- |
| `.m-screen-in` | Slide in from the right (`translateX(100%)`) | 340ms |
| `.m-sheet-up` | Rise from the bottom (`translateY(100%)`) | 360ms |
| `.m-toast-in` | Drop in from above the top edge (phone toast) | 320ms |
| `.m-toast-up` | Rise in from below the bottom edge (desktop toast) | 320ms |
| `.m-pop-in` | Drop 12px into place (desktop: 8px, 200ms); menus, context menus, popovers | 280ms |
| `.m-rise-in` | Rise 20px into place; desktop dialogs. Every `.app-modal-panel` gets it too (a sheet on phones) | 280ms |
| `.m-press` | Scale to 0.97 while pressed; colours still ease on hover | 160ms |

There is no fade class any more. The modal backdrop appears at once and the panel carries the
motion. (The old `animate-in fade-in zoom-in-95` classes did nothing, since no animation plugin is
installed. Don't bring them back.)

`prefers-reduced-motion: reduce` turns off every entrance animation and the press scale.

## 7. Touch and layout rules

- `.m-shell` turns off the tap highlight and sets `touch-action: manipulation` (no double-tap zoom
  delay).
- Focus ring: `outline: 2px solid sky-400`, 2px offset, only on `:focus-visible`.
- Hit targets are at least 44×44px. Inside modals on phones, buttons, links and inputs get
  `min-height: 44px`. Icon-only buttons are also 44px wide.
- Small text grows inside sheets on phones: `text-[10px]`→12px, `text-[11px]`→13px,
  `text-xs`→14px, `text-sm`→16px, `text-base`→18px.
- On coarse pointers, canvas resize handles, ports and in-card buttons get an invisible padded hit
  area (12–14px each side), and image resize grips are always visible at 32px.
- Use `.h-app` (100dvh) for full-height screens and the safe-area padding helpers (`pb-safe`, etc.)
  so content stays clear of the toolbar, notch and home indicator.
- **Landscape**: the note editor keeps a readable measure of about 70 characters (a 760px centred
  column), with paper either side and clear of the camera cutout. Bottom padding drops to 64px.
- Canvas on phones: the floating title bar is hidden, the add-toolbar becomes a 44px icon bar along
  the bottom, and the zoom controls sit above it.

## 8. Tablet layout

`TabletShell` (`src/components/tablet/`) is a writing desk: touch-first and wide, with the same
tokens, paper, cloth spines and accent meanings as the phone and desktop. Only its layout and sizes
are its own.

- **Wide (window at least 1000px, `WIDE_PX`)**: the **shelf** (272px, `page`), the **index**
  (348px, `leaf`) and the page side by side. The focus toggle in the page header folds shelf and
  index into a 64px rail of icons (`noetic.tablet.focus` in localStorage). Choosing a place from
  the rail leaves focus mode.
- **Narrow (portrait)**: the page alone. Shelf (256px) and index (332px) slide in together as a
  drawer from the menu button; there is no edge swipe, because Android's own Back gesture owns
  that edge. Opening a note or pressing Back closes the drawer.
- **The shelf** shows the workspace name as a 26px `font-headline` title with its counts beneath,
  then Home, All notes and Inbox (with a count), then Pinned, then **Notebooks** (top folders, each
  with its cloth spine, `clothStyle()` in `src/components/spines.ts`, and its note count). Last come
  the sync chip, Settings and the screen's one primary button, **Rough note**.
- **Where you are** is marked the same way on the shelf and in the index: a raised `leaf-2` fill
  and a 3px `sky-400` ribbon at the row's left edge, like a bookmark.
- **The index** is ruled (`.m-ruled`) like a notebook's contents page. A folder's title has its
  spine beside it. Sub-folders come first, as spine rows with counts. Note titles are 16.5px
  Literata, with the time since the last edit and a sync dot (amber: not uploaded, orange: conflict)
  beneath; on Home, the folder too. Rows are at least 64px tall. Every row has a visible `⋯`, and a
  long press opens the same menu (pin, rename, delete).
- **The desk** is the page when no note is open. It shows today's date as a 40px `font-headline`
  title, the note count and a link to rough notes waiting, and the last edited note as a slip of
  night paper (grain and margin line) to pick up. When the shelf is out of sight (portrait, focus)
  it also shows the notebooks as spine cards and the recently edited notes, and **Rough note**
  becomes its primary button.
- **The page**: the formatting bar sits under the header (44px buttons, centred, scrolls sideways
  when narrow). The note is on night paper in a centred 760px column at 18.5px Literata
  (`html.t-theme .m-paper`). The header shows the sync chip only when the shelf is out of sight.
- **Press and motion** (`.t-press`, `.t-fade`, `.t-drawer` in `index.css`): on press a control
  sinks 1px and scales to .985 over 90ms. Colours step in over 150ms. The drawer slides in over
  200ms and out over 120ms, on `cubic-bezier(0.2, 0.8, 0.2, 1)`. Tailwind v4 moves it with the CSS
  `translate` property, so the transition names `translate`. Under reduced motion only colours and
  opacity change.
- Sheets (rename, new note, delete, item menu) are the phone's, which cap at `max-w-xl` and centre.
  Sign-in, choosing versions and rough notes use the desktop dialogs.

## 9. Android widgets and native surfaces

Native Android surfaces match the chrome. The quick-capture dialog style `NoeticQuickCapture`
(`src-tauri/gen/android/app/src/main/res/values/`) uses accent `#38BDF8` (sky-400) and primary
text `#F6F7F8` (`ink-hi`). When you change the chrome palette, check the widget layouts and
drawables under `res/` as well.

## 10. Checklist for new UI (desktop, tablet or phone)

1. Use token utilities (`bg-page`, `bg-leaf`, `text-ink`, `text-soft`, `border-rule`), not hex.
2. Pick accent hues by meaning (section 2), and don't introduce new ones.
3. Wrap anything that shows note content in `.m-paper`. Keep chrome outside it.
4. Use `font-headline` for titles (Literata).
5. Enter with `.m-screen-in` / `.m-sheet-up` / `.m-pop-in` / `.m-rise-in`, never a fade. Add
   `.m-press` to tappable cards and dialog buttons.
6. On the phone, make every target at least 44px, and inputs 16px.
7. Respect safe areas and reduced motion.
