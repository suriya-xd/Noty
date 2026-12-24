# Note page on the app theme

Status: approved 2026-12-24.

**Why:** the open note's warm "night paper" look is off theme with the rest of the app. Consistency
matters more here than the blue-light-filter effect.

**Goal:** the note viewer/editor looks like the graphite chrome on desktop, phone and tablet.
Rough notes and the tablet's last-edited card follow, since they share the paper.

**Non-goals:** no "paper mode" setting; no change to layout, text size, line height, column width or
editor behaviour. Canvases keep their look.

## Design

- Remove every `.m-paper` colour override: surfaces, text, borders and accents come from the app.
- Remove the grain, the margin line, and the extra left indent that made room for the line.
- Headings are near-white ink, told apart by size and weight. No blue, indigo or violet headings.
- Links, caret, checkboxes and quote bars use the app's sky accent; status colours are the app's own.
- Body text is Inter; the note title and headings are Literata; code is JetBrains Mono.
- Update `docs/mobile-theme.md` to match.

## Approaches

1. **App colours, Inter body, Literata headings (picked):** follows the app's own type rule. Less bookish.
2. App colours, Literata throughout: more bookish, still a little separate from the app.
3. Only delete the paper class: rejected, because the editor's fallback colours bring back blue,
   indigo and violet headings, and purple means "canvas" in this app.

## Left to the builder

Class naming, and the exact neutral steps for secondary text, chosen from the existing tokens.
