---
name: CI Pulse
description: Readiness to merge and deploy, at a glance, on the XENEON EDGE touch strip.
colors:
  state-ok-seed: "#3fb950"
  state-bad-seed: "#f85149"
  state-run-seed: "#d29922"
typography:
  title:
    fontFamily: "var(--s-font), Segoe UI Variable Text, Segoe UI, sans-serif"
    fontSize: "21px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  body:
    fontFamily: "var(--s-font), Segoe UI Variable Text, Segoe UI, sans-serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.3
  label:
    fontFamily: "var(--s-label-font), Segoe UI Variable Text, Segoe UI, sans-serif"
    fontSize: "18px"
    fontWeight: 400
  numeral:
    fontFamily: "var(--s-num-font), Segoe UI Variable Display, Segoe UI, sans-serif"
    fontSize: "26px"
    fontWeight: 650
    fontFeature: "tnum"
  headline:
    fontFamily: "var(--s-num-font), Segoe UI Variable Display, Segoe UI, sans-serif"
    fontSize: "27px"
    fontWeight: 650
    lineHeight: 1.15
    letterSpacing: "-0.02em"
rounded:
  card: "22px"
  badge: "12px"
  pill: "99px"
  pip: "3px"
spacing:
  frame: "16px 18px"
  region-gap: "12px 14px"
  tile-gap: "8px 10px"
  tap: "60px"
components:
  summary-chip:
    rounded: "{rounded.pill}"
    height: "40px"
    padding: "0 15px 0 12px"
    typography: "{typography.label}"
  pr-tile:
    rounded: "{rounded.card}"
    padding: "6px 16px 6px 10px"
    height: "60px"
    typography: "{typography.title}"
  state-badge:
    rounded: "{rounded.badge}"
    size: "42px"
  build-card:
    rounded: "{rounded.card}"
    padding: "14px 16px"
    typography: "{typography.headline}"
  build-line:
    rounded: "{rounded.card}"
    padding: "0 14px"
    height: "60px"
  new-pill:
    rounded: "{rounded.pill}"
    height: "26px"
    padding: "0 10px"
  check-pip:
    rounded: "{rounded.pip}"
    width: "18px"
    height: "6px"
---

# Design System: CI Pulse

## Overview

**Creative North Star: "The Glance Strip"**

CI Pulse is a set of translucent tiles floating over the user's wallpaper on a 2560 x 720 touch strip, read from the corner of the eye at arm's length. It does not own a look. Colour, type and shape belong to the shared Style system of icue-edge-widgets (`widget-styles.css`, `xeneon-widget.css`, `widget-runtime.js`, copied verbatim and never edited); CI Pulse's own layer (`widget/styles/style.css`) only consumes those tokens and adds three things the Styles cannot: a legibility layer for transparency, a state vocabulary, and per-slot density.

The default Style is Apple (`widgetStyle` = `apple`). Every rule below must hold under all 22 presets, from Paper (light) to Terminal (mono, uppercase) to Brutalist (solid badge ink, offset shadow), because the user switches them freely in iCUE.

**Key Characteristics:**
- Palette-free: every surface, text and accent colour is a `--x-*` token; only state hues are seeded locally.
- Wallpaper-safe: a scrim and a text lift that grow only as the background becomes transparent.
- Attention-ordered: one icon + one colour role per state; the list is sorted by what needs the person.
- Touch-only: 60 px targets, no hover, tap opens GitHub, top chips filter.

## Colors

CI Pulse inherits its palette from the active Style and seeds only the three state hues, which are mixed toward the text colour so they hold on dark and light Styles alike.

### Primary
- **Style accent** (`--x-accent`, via `--c-accent`): the "review requested" role, the "elsewhere" chip icon, the focus outline, the pressed-chip outline fallback, the "New" pill tint and the one-time change flash. Never set locally.

### Secondary (state roles)
- **Pass Green** (`--c-ok`: `state-ok-seed` 72% mixed in oklab with `--x-text`): ready to merge, image ready, passed checks and jobs, the "can merge" / "can deploy" chip icons.
- **Fail Red** (`--c-bad`: `state-bad-seed` 76% toward `--x-text`): failed checks, failed builds, settings and access errors, the "need you" chip icon.
- **Running Amber** (`--c-run`: `state-run-seed` 76% toward `--x-text`): running, queued, awaiting approval; also the build progress fill (it overrides the Style's `--s-bar-fill`, because the bar means "building", not "brand").

### Neutral
- **Text / muted / dim** (`--x-text`, `--x-muted`, `--x-dim` from the Style): titles, meta lines, quiet states (passed without merge state, no CI, blocked, draft).
- **Tint** (`--tint`, text at 7%) and **Tint 2** (text at 13%): default tile and chip fill when the Style sets no `--s-card-bg` / `--s-badge-bg`; pip and progress track.
- **Hairline** (`--hair`, text at 15%): default tile border when the Style sets no `--s-card-border`.

### Named Rules
**The Borrowed Palette Rule.** `style.css` never declares a surface, text or accent hex. Those come from `--x-text`, `--x-bg`, `--x-accent` (Style preset, or the user's iCUE colour pickers, which win). The three state seeds are the only literal colours CI Pulse owns.

**The Toward-Ink Rule.** A state colour is always its seed mixed toward `--x-text`, never the raw seed. That is what keeps red legible on Paper and on Abyss with the same rule.

**The See-Through Rule.** Legibility scales with transparency, never with the Style. `--see` = `1 - --x-bg-opacity`; `--scrim` (the background colour at `--see` x 55%) is layered under every tile and chip fill; `--lift` (a 1 px 2 px text shadow of the background colour at `--see` x 85%) sits under all text. At an opaque background both are zero.

## Typography

**Body Font:** the Style's `--s-font` (fallback Segoe UI Variable Text, Segoe UI)
**Label Font:** `--s-label-font` (chips, "New" pill), falling back to `--s-font`
**Numeral Font:** `--s-num-font` (fractions, chip counts, build headline), falling back to `--s-font`
**Mono:** Consolas / Cascadia Mono, only for commit SHAs.

**Character:** Whatever the Style says; CI Pulse fixes only sizes and weights, and lets the Style set case, tracking and numeral weight (`--s-num-w`, `--s-num-track`, `--s-badge-case`, `--s-badge-track`).

### Hierarchy
- **Headline** (650 or `--s-num-w`, 27px, 1.15): the build card's verdict ("Image ready", "Building image", "Build failed").
- **Numeral** (650 or `--s-num-w`, 26px, tabular): a tile's `done/total`, with the total at 18px/500 in dim. Chip counts are 20px/700.
- **Title** (600, 21px, 1.2, -0.01em; 22px at L and XL): pull request title, single line, ellipsis.
- **Body / meta** (18px, 1.3, muted): the reason line, `repo #n · age`; the reason is coloured by its state role.
- **Label** (18px): chip words, check and job names, branch names.

### Named Rules
**The 18 px Floor Rule.** Nothing a person reads is smaller than 18 px. Titles and numerals scale up for larger slots; the floor never scales down.

## Layout

A CSS grid frame (padding 16px 18px, gaps 12px 14px) with three areas: the summary row on top (44px), pull request tiles, and the builds column (`--deploy-w`). With no deploy watch the builds column disappears and tiles take its place ("solo", two columns).

Tile rows are computed, not scrolled: `rows = floor((height + gap) / (--tile-min + gap))`, `--rows` is written back to the grid, and extra rows are collapsed to 0. Nothing ever scrolls.

### Per slot
| Slot | Arrangement | Detail |
|---|---|---|
| 840 x 344 (S) | Summary; tiles (1 column, `--tile-min` 72px) beside a 286px builds column | First build as a full card, later builds as one-line rows |
| 696 x 416 | As S, builds column 244px, chips 10/12px side padding | Same |
| 840 x 696 (M) | Summary, then builds across in a row (~248px per card), then a one-column list (`--tile-min` 76px) | Check pips beside each fraction |
| 696 x 840 | As M, summary chips wrap, builds stack in rows | Pips |
| 1688 x 696 (L) | Tiles in 2 columns (`--tile-min` 112px), builds column 460px | Pips, named check chips under each tile, job list in each build card |
| 696 x 1688 | One column: summary (wraps), builds stacked, list | Pips, check names, jobs |
| 2536 x 696 (XL) | Tiles in 3 columns, builds column 560px | As L |
| 696 x 2536 | As 696 x 1688 with more rows | As L |

### Builds fitting
Vertical builds: full cards while they fit; then, from the last upward, cards become one-line rows; then the tail is replaced by an "N more builds" row that switches the list to the build filter. Horizontal builds (M): as many cards as fit, the last slot becomes "N more" when they don't. Builds sort failed, error, ready, building, pending, passed, cancelled, none.

### Paging
When the list overflows, `pages = ceil(items / (rows x columns))` and a pager chip ("1/3 ›") appears at the right of the summary. A tap advances and wraps. Changing a filter or settings returns to page 1. A resize or late webfont re-measures rows and pages.

### Summary collapse
The summary row measures its chips (their own boxes, not the touch margin) and, while anything overflows, steps through: 1) the "elsewhere" chip loses its word; 2) the "elsewhere" chip goes; 3) the three question chips lose their words, keeping icon and count. The pager and the freshness label never shrink.

## Elevation & Depth

Flat by default. Depth is tonal: a translucent tint over the transparency scrim. Shadows appear only when the Style supplies `--s-card-shadow` (Paper, Corsair, Brutalist, Synthwave); CI Pulse adds none of its own except the `--lift` text shadow, which is a legibility device, not elevation.

**The Scrim-Under-Everything Rule.** Every filled surface is `linear-gradient(<Style fill or --tint>) , var(--scrim)`: the Style's fill on top, the scrim beneath, so a tile reads on any wallpaper without becoming an opaque block. The loading/error plate (`.x-overlay`) is made transparent for the same reason.

## Shapes

Corners follow the Style but are capped: tiles and build cards use `min(--s-radius, 22px)` (`rounded.card` is that cap), so Google's 28px does not swallow a 60px tile. Square Styles (SpaceX, Terminal, Corsair, Brutalist) stay square. State badges use `min(card radius, 12px)`. Chips, the "New" pill and check chips use `--s-pill` (0 on square Styles). Pips are 18 x 6 bars at 3px. The Style's `--s-clip` is honoured on tiles and cards.

## Components

### Summary chips
- **Style:** 40px pill, Style badge fill (`--s-badge-bg`, else `--tint`) over the scrim, `--s-badge-border`, icon 20px in its role colour, count 20px/700, word 18px. When a Style paints solid badge ink (Brutalist, Pastel), icons take `--s-badge-text` too.
- **Set:** "need you" (alert, red: failed, error, review, approval, blocked, plus settings/access problems), "can merge" (merge, green), "can deploy" (box, green; only with a deploy watch), "elsewhere" (eye, accent; reviews requested in other repositories; opens GitHub's review-requested page instead of filtering), pager.
- **State:** a zero count renders at 55% opacity with a dim icon. Pressed filter: text ink plus a 2px outline (badge ink or accent) offset 3px. A second tap clears the filter.
- **Touch:** an invisible `::after` margin (-10px vertical, -4px horizontal) makes the 40px chip a 60px target.

### Pull request tile
- **Structure:** 42px state badge (icon 24px in the role colour on a 16% wash of it), title, reason line, and at the right the fraction, or "No CI" / "Not started" / "No checks" / "Unread" in dim when there are no checks.
- **Container:** card radius, Style card fill over the scrim, `--s-card-border` else a hairline, min height 60px.
- **New:** an accent pill "New" before the title until the person opens it from the widget (less than a day old).
- **Changed:** a state change since the last poll flashes the tile once with a 26% accent wash (2.6s) and lifts it within its rank.
- **Detail:** pips (one bar per check, up to 12: green pass, half-green skip, red fail, breathing amber run, amber ring for approval, tint for queued) at M and up; named check chips (up to 10) at L, XL and the tall slots.

### Build card
- **Full:** badge + repo + branch, the verdict as headline (green "Image ready", red failure), an amber progress bar with "n/m jobs" while building, SHA and age, and the job list (up to 8) at L, XL and tall slots.
- **Line:** one 60px row, icon + repo + short verdict, used for later builds when space runs out and for "N more builds".

### State vocabulary
One icon and one colour role per state; icons are inline SVG symbols from the page's sprite (stroke 2, 24 grid).

| State | Icon | Role | Rank |
|---|---|---|---|
| CI failed | x-circle | bad | 0 |
| Settings / access error | alert triangle | bad | 1 |
| Review requested | eye | accent | 2 |
| Ready to merge | merge | ok | 3 |
| New (promoted) | its own | its own | 4 |
| Running / queued | spinner / clock | run | 5 |
| Awaiting approval | clock | run | 6 |
| Merge blocked | lock | muted | 7 |
| Unreadable this poll | alert triangle | dim | 7 |
| Checks passed, merge state unknown | check | muted | 8 |
| No CI | dash | muted | 9 |
| Draft | dashed circle | dim | 10 |
| Image ready (build) | box | ok | 2 |
| Building / pending (build) | spinner / clock | run | 3 / 4 |
| Cancelled / no runs (build) | dash | dim | 6 / 7 |

Inside one rank, the most recently changed comes first, then the newest. "No CI", "not started" and "unreadable" never share an icon or a colour with pass or fail.

### Empty and blocking states
An empty list or filter shows a 24px title and a muted line ("Nothing needs you", "Nothing to merge yet", "No builds", "No open pull requests"). Missing settings, rate limit and unreachable GitHub use the shared `.x-overlay` plate on a transparent ground; a stale-but-shown list adds a dim "Offline · 4 min ago" / "Rate limited" / "Updated 6 min ago" label at the right of the summary.

## Do's and Don'ts

### Do:
- **Do** take every surface, text and accent colour from `--x-*` and `--s-*`, with a local fallback only (`--tint`, `--hair`) where a Style sets none.
- **Do** mix every state colour toward `--x-text` (72-76% seed) and put `--scrim` under every fill and `--lift` under all text.
- **Do** give every tappable element a 60px target, visibly or through an invisible margin, with `role="button"`, Enter/Space, and a 2px accent focus outline.
- **Do** pair every state with both its icon and its role colour, and sort by the attention ranks above.
- **Do** page the list with the pager chip and collapse summary words in the documented order rather than scrolling or shrinking text.
- **Do** verify a change under Apple (default), Paper, Terminal and Brutalist at 60-90% background.

### Don't:
- **Don't** edit `widget-styles.css`, `xeneon-widget.css` or `widget-runtime.js`; they are verbatim copies from icue-edge-widgets/shared.
- **Don't** restate a Style preset's colours as CI Pulse's palette or hard-code them in `style.css`.
- **Don't** rely on hover for anything; the only press feedback is a 0.985 scale on `:active`.
- **Don't** show "no CI", "not started" or "could not read" in green or red.
- **Don't** set text under 18px.
- **Don't** put an opaque block over the wallpaper, including the error plate.
