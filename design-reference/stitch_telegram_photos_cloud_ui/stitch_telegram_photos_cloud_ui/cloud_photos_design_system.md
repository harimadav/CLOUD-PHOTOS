---
name: "CLOUD PHOTOS"
description: "A clean, photography-first cloud gallery design system balancing crisp neutral surfaces with dependable cobalt accents across light and dark modes."
---

## Overview

CLOUD PHOTOS is a personal photo and video cloud management platform designed for clarity, speed, and trust. Its visual language puts the user's photography and video memories at the center, using quiet neutral surfaces, generous whitespace, and restrained cobalt-blue accents rather than heavy chrome, decorative gradients, or dashboard clutter.

The design system combines **Minimalism** and **Corporate / Modern** clarity: crisp, edge-to-edge media grids inspired by the structural simplicity of modern cloud galleries, paired with predictable navigation, clear chronological date grouping, and accessible light and dark themes.

## Colors

The palette pairs pure, distraction-free gallery canvases with a dependable cobalt-blue primary accent (`#4268C5` in light mode for WCAG AA button contrast, `#5277D8` as the brand accent, and `#B3C5FF` in dark mode). Surfaces step cleanly from the main gallery canvas (`#FFFFFF` light / `#121319` dark) to the subtle navigation rail (`#FAFAFC` light / `#1A1B21` dark) and secondary containers (`#F7F8FA` light / `#1E1F26` dark).

- **Primary:** Cobalt blue for primary actions (Upload, Create Album, Sign In), active navigation pills, and selected thumbnail rings.
- **Neutral Surfaces:** Pure white and soft cool grays in light mode; deep slate-charcoal neutrals in dark mode (never pure `#000000`, preventing halation around white text and bright photos).
- **Semantic Status:** Emerald green (`success`), warm amber (`warning`), and coral red (`error`) reserved strictly for upload progress, validation, and destructive Trash confirmations.

```yaml
colors:
  brand-accent: "#5277D8"
  success: "#2E9D68"
  on-success: "#242424"
  warning: "#E5A13A"
  on-warning: "#1A1B21"
  light:
    primary: "#4268C5"
    on-primary: "#FFFFFF"
    primary-container: "#EEF0FF"
    on-primary-container: "#0D409F"
    secondary: "#515D83"
    on-secondary: "#FFFFFF"
    secondary-container: "#E8ECF6"
    on-secondary-container: "#202124"
    background: "#FFFFFF"
    on-background: "#202124"
    surface: "#FFFFFF"
    surface-sidebar: "#FAFAFC"
    surface-container-low: "#F7F8FA"
    surface-container: "#F1F3F6"
    surface-container-high: "#E8EAED"
    on-surface: "#202124"
    on-surface-variant: "#5F6368"
    outline: "#747684"
    outline-variant: "#E8EAED"
    error: "#C53935"
    on-error: "#FFFFFF"
    error-container: "#FDECEC"
    on-error-container: "#8C1D1A"
  dark:
    primary: "#B3C5FF"
    on-primary: "#002B75"
    primary-container: "#253B73"
    on-primary-container: "#DBE1FF"
    secondary: "#B9C5F1"
    on-secondary: "#222F52"
    secondary-container: "#282A30"
    on-secondary-container: "#E2E2EA"
    background: "#121319"
    on-background: "#E2E2EA"
    surface: "#121319"
    surface-sidebar: "#1A1B21"
    surface-container-low: "#1A1B21"
    surface-container: "#1E1F26"
    surface-container-high: "#282A30"
    on-surface: "#E2E2EA"
    on-surface-variant: "#9AA0A6"
    outline: "#8E909E"
    outline-variant: "#2F313A"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#5C1414"
    on-error-container: "#FFDAD6"
```

## Typography

**Inter** serves as the unified typeface across headlines, UI controls, and body copy for clean legibility at both thumbnail-caption scale and page-header scale. **Source Code Pro** is used for technical filenames, file extensions, and media dimensions in detail panels. Numeric counters, timestamps, and file sizes always use `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "Inter"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.2px
  title-lg:
    fontFamily: "Inter"
    fontSize: 17px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.2px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

The authenticated application uses a fixed left sidebar (`240px` on desktop, collapsible drawer on tablet/mobile) paired with a sticky top header (`64px` height) housing the filename search bar and user account controls. The main content area is a fluid gallery grid that adapts from 2 columns on mobile (`390px`), 3–4 columns on tablet (`768px`), to 5–6 columns on desktop (`1280px+`) with a consistent `4px`–`8px` media tile gap and `24px`–`32px` page margins.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 24px
```

## Elevation & Depth

Telegram Photos Cloud relies on **Tonal layers** and **Low-contrast outlines** rather than heavy drop shadows. The sidebar, search bar, and album cards are separated from the gallery canvas through subtle background shifts (`surface-sidebar`, `surface-container-low`) and `1px` `outline-variant` borders. Ambient shadows are reserved exclusively for floating overlays: the bulk selection action bar, account dropdowns, upload dialogs, and the media preview lightbox.

## Shapes

Corners are crisp and modern without feeling overly playful. Media thumbnails use a subtle `8px` radius so photos feel clean and uncropped at the corners; buttons, inputs, and search pills use `8px`–`9999px`; dialogs and album cards use `12px`–`16px`.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is quick, purposeful, and understated. Hovering a photo reveals its selection checkbox and subtle scrim within `120ms`; dialogs and lightbox previews enter with a `220ms` decelerating curve. Nothing loops or bounces, and `prefers-reduced-motion` is respected across all transitions.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Calm, clear, and trustworthy. Copy speaks plainly about the user's photos, videos, and albums without marketing fluff or technical jargon about Telegram MTProto or Supabase.
- **Capitalisation:** Sentence case for all subtitles, empty states, dialogs, and toast messages; title case for top-level navigation items (`Photos`, `Albums`, `Favorites`, `Trash`, `Settings`).
- **Terminology:** Use `Photos & Videos`, `Albums`, `Favorites`, `Trash`, and `Download original`. Never display storage quotas, GB capacity bars, or AI/face-recognition search labels.
- **Button labels:** Verb-first and outcome-specific (`Upload Photos & Videos`, `Create Album`, `Restore Item`, `Permanently Delete`).
- **Trash policy:** Always state the 48-hour permanent deletion window clearly and only show remaining time when derived from a deletion timestamp.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Modal** → `@components/modal.html` — `modal-standard`, `modal-alert`, `modal-drawer`
- **Searchbar** → `@components/searchbar.html` — `searchbar-standard`, `searchbar-with-suggestions`
