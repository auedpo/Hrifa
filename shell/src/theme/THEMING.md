# Shell theming

`src/theme/` is the only place that owns global visual decisions.

## Layers

1. `tokens.ts` holds the values the application deliberately owns: two neutral ramps (`gray` Warm
   Alabaster for light, `dark` Warm Graphite for dark), the Studio Petrol primary ramp (`#1f7080`
   at step 6, `#2c96a6` at step 5), `STUDIO_MARKS` / `STUDIO_TINT_TEXT`, `TRACK_PALETTE` (11×3
   matte track swatches + `trackPaletteInk`), and the legacy marker ramp. `foundation.ts` owns the
   compact 22px (`1.375rem`) type, spacing, radius, and component defaults (`xs` / `compact-xs` /
   `sm`). Omitted Mantine values (`shadows`, `breakpoints`) use Mantine defaults.
2. `semantic.ts` maps application roles such as `--panel` and `--text-muted` to steps in those ramps
   and emits the per-scheme color variables (`--mark-*`, `--tint-*`). Applets use roles, never
   palette positions.
3. Shared primitives such as `Surface` consume those roles. Pages select a primitive and a semantic
   tone instead of adding panel styles themselves.

## Neutral roles

One warm neutral family, lightest to darkest in each ramp. Mantine's stock role mapping is kept
except in the three places `semantic.ts` overrides it (the page is its own tier; generic borders are
subtler than control outlines; light-mode hover is `gray-1`).

| Role | Light | Dark |
| --- | --- | --- |
| Page (`--surface`) | `gray-0` | `dark-8` |
| Panel (`--panel`, Mantine body) | 40% `gray-0` / `white` | `dark-7` |
| Raised (`--panel-raised`) | `white` | `dark-6` |
| Inset (`--panel-inset`) | `gray-2` | `dark-9` |
| Hover | `gray-1` | `dark-5` |
| Border (`--border`) | `gray-3` | 28% `dark-4` / `dark-5` |
| Control border (`--control-border`, inputs) | `gray-4` | `dark-4` |
| Subtle text / placeholder (`--text-subtle`) | `gray-5` | `dark-3` |
| Muted text (`--text-muted`) | `gray-6` | `dark-2` |
| Text (`--text`) | `black` | `dark-0` |

Danger text (`--text-danger`) is the red for error and caution text and borders. Use it for any red
text on a panel or input, never `--mark-red` (marks, 3:1) or Mantine's red shades. Mantine's own
`--mantine-color-error` is set to it in both schemes, so every error input (border, typed text,
placeholder, icon, message) uses it. It differs per scheme because one value cannot do both jobs:
dark is `--tint-red-text` (`#ffd6d4`, 7.55:1 on `--panel`); light is `--mark-red` mixed 85% with
`--text` (`#9a302c`), which stays clearly red instead of near-black. Measured: light 6.62:1 on
`--panel`, 6.22:1 on `--surface` (input background), 5.66:1 on `--panel-slot`; dark 7.55:1 on
`--panel`, 9.81:1 on `--surface` (input background), 5.97:1 on `--panel-slot`.

Radix Colors (tile scales). `src/theme/radix.ts` holds the Radix Colors 3.0.0 scales (MIT license, notice in the file header; values copied from
the package, no dependency added) for the eight hues red, orange, yellow, green, cyan, blue, violet and pink, 12 steps each, light and dark.
`createSemanticResolver` emits them as `--rx-<hue>-<step>` for steps 2 to 12 in both schemes. Radix gives each step a job: 1 to 2 subtle
backgrounds, 3 to 5 component backgrounds, 6 to 8 borders, 9 to 10 solid fills, 11 to 12 text. Pages never use the steps directly: they use
the lab's tile helper (`state/tileColors.ts`, one `TILE` constant holds every step number), which builds three looks, in both schemes:
Tinted (fill step 3, 4 or 5 with step 12 text; the default), Outlined (neutral slot fill, border step 6, 7 or 8, text step 11 in dark and 12 in
light) and Solid (fill step 7, 8 or 9, black or white text, whichever reads better, bumping a step when needed), each with an optional stacked
outline (Tinted border step 8, Solid border step 11), and a receding look for dimmed cells (fill step 2, text step 11 or 12). A wheel position
between two hues blends the same step of both hues (`color-mix` in oklch). Measured (WCAG, real neutrals): text at least 4.5:1 on every tile
(worst: Solid strong red 4.52:1; Tinted text 8.2 light and 8.0 dark; Outlined text on the slot 8.98 light and 5.52 dark; dimmed text 10.62 and
8.38); tile fills are close to the panel by design (Tinted fills 1.02 to 1.18:1, borders 2.0 to 2.25:1; only the Solid step 11 border clears 3:1,
4.29 light and 6.22 dark), so the optional outline carries the edge. Radix tunes its scales with APCA, the tests here use WCAG 4.5:1.
Tests: `src/theme/radix.test.ts`, `src/pages/harmonic-field-lab/state/tileColors.test.ts`. The Developer options are `tileLook` and `tileOutline`.

The dark ramp is a barely-warm gray with wide steps (levels sampled from Bitwig's dark UI, which is
neutral; the warmth is a deliberate small red-to-blue lean) so saturated marks read cleanly on it.
The light ramp is warmer.

## Studio tiers

Dense editors (the composition workbench) need more surface tiers than page/panel/inset. These roles
sit alongside the ones above; light mode gets the nearest equivalents.

| Role | Use | Dark | Light |
| --- | --- | --- | --- |
| `--panel-well` | deepest recess: screens, plots, minimap, VU wells | `dark-9` `#222221` | `gray-2` `#d4d2cd` |
| `--surface` | page floor, gaps, splitters, recessed inputs | `dark-8` `#313130` | `gray-0` `#ecebe8` |
| `--panel` | sidebars, inspector, outliner | `dark-7` `#434241` | 40% `gray-0` / `white` |
| `--panel-slot` | empty cells, clip slots, inset groups, push buttons | `dark-6` `#525150` | `gray-1` `#e2e1dd` |
| `--panel-body` | work area: canvas, lanes, device body | `dark-5` `#5d5c5b` | `white` `#f7f6f4` |
| `--panel-header` | device and panel headers | 50% `dark-6` / `dark-7` | `gray-1` `#e2e1dd` |
| `--seam` | recessed 1px hardware bezels on buttons, inputs, segmented controls, S/M toggles | 55% `black` / `dark-9` | `gray-3` `#b6b4ae` |
| `--border` | generic panel/card borders and structural diagram outlines | 28% `dark-4` / `dark-5` | `gray-3` `#b6b4ae` |
| `--grid` | diagram strokes (pitch rings, lattices, VU frames/troughs), gridlines, dividers | 52% `dark-4` / `dark-5` | 60% `gray-4` / `gray-3` |
| `--chrome` | raised clickable control hover surface, Master strip | `dark-5` `#5d5c5b` | `white` `#f7f6f4` |

Use `--seam` for recessed 1px chrome bezels around buttons, inputs, segmented controls, and Solo/Mute
switches; use `--grid` (or `--border`) for diagram strokes, rings, meter wells, and dividers drawn
over `--panel`, `--panel-inset`, `--panel-well`, or `--panel-body` so lines never disappear into dark wells.

Targets, enforced by `palette.test.ts`: main text 7:1 or more on the panel; muted and subtle text
4.5:1 or more, and main text visibly stronger than muted (1.5:1 between them); control borders 3:1
or more on the panel; the panel separable from the page; each ramp in strict lightness order.

## Cursor roles

Custom pointers are theme roles too, so every control that behaves the same shows the same pointer.
Use `cursor: var(--cursor-<role>)`; never paste an image URL into a component. The image is a 32px
or smaller inline SVG with a fallback keyword. The cursor reference mock is
`arcs/workbench/old/mock-cursors.html`.

| Role | Use | Fallback |
| --- | --- | --- |
| `--cursor-scrub` | a box whose number changes by dragging (arrow plus small up-down arrow); it stays visible while dragging, never `cursor: none` (W-139: a page cannot warp the pointer back as Bitwig does) | `ns-resize` |

## One accent, many categories

Apps that use several colors to mean different things draw from four separate roles:

- **Accent**: Studio Petrol (`tokens.primary`, `#1f7080` at step 6 for solid fills; `#2c96a6` at
  step 5 for focus rings, `--accent-border`, and tinted active chips). Focus, selection, links,
  primary actions. It never encodes data. `--mantine-primary-color-light*` uses `tokens.primary`
  directly (20%/30% `--accent` with `primary[9]` text in light mode; 30%/42% `primary[5]` over
  `--panel-slot` with `primary[0]` text in dark mode), never Radix blue.
- **Status**: success, warning, danger and info are green, orange, red and blue tints, always with an
  icon and a word, never color alone.
- **Categories**: eight core matte hues (`STUDIO_MARKS` in `tokens.ts`: red, orange, yellow, green,
  cyan, blue, violet, pink) emitted by `studioMarkVariables` as `--mark-<hue>`. Lime, teal, indigo
  and grape remain from `markers.ts` so legacy Mantine/saved hues keep working. Address a category
  by hue name through `--mark-<hue>` or `markHue`.
- **Tints**: `--tint-<hue>-bg`, `-bg-hover` and `-text`: a faint fill with hue-colored text
  (`STUDIO_TINT_TEXT`, >= 7.8:1 dark / >= 9:1 light), for chips and badges that say what kind of
  thing something is. Mantine's "light" variants use the same values. `radixVariables` emits only
  `--rx-<hue>-<step>` strictly for scientific heatmap tiles and never overwrites `--mark-*` or
  `--tint-*`. `trackPaletteVariables` emits `--track-<hue>[-deep|-soft]` and contrast-matched
  `--track-<hue>[-deep|-soft]-ink` for the 11×3 track color picker.

`--mark-<hue>` is the hue as a mark (line, dot, text) on a panel: calibrated matte hexes from
`STUDIO_MARKS` for the 8 core hues (>= 4.5:1 on `--panel` and |Lc| >= 47 on `--panel-well` in both
schemes) and `markLightness` in `markers.ts` for legacy secondary hues. Filled controls use the
shared ramp step 6 in both schemes, where white text holds 4.5:1 or more on every hue.

Hue alone is not enough for two marks that appear together. Where a view shows red beside orange,
yellow beside green, or blue beside violet, add a second channel: a dash pattern, a shape or a
label. The palette test lists the tightest pairs under deuteranopia and protanopia.

## Structure and state rules

Roles say what color a surface is. These rules say how surfaces are arranged and how controls show
their state, so dense editors stay readable as they grow. They apply in both color schemes. The
approach follows cirrhoz's "Bitwig Studio Refurbished" (consistency, complexity, contrast, clarity),
adapted to our roles and accessibility targets.

Status: the rules below are the standard going forward. `--panel-screen`, the state primitives and
the stylelint rule are a plan, not built and not scheduled in any arc; until they are, follow the rule
by hand and do not invent a local substitute.

### 1. Separate by tier, not by line (divider budget)

Every nested envelope and divider adds visual noise. Between two adjacent regions:

- Separate them with a tier step first (`--panel` beside `--panel-body`, `--surface` gaps).
- Use a line (`--grid`, or `--border` on a non-body surface) only when the tiers cannot separate them,
  for example two regions that share a tier.
- Never more than one line between two regions. A region's own outline plus a header underline plus a
  column rule plus a footer rule is a violation: keep the outline, or the internal rules, not both.
- Do not wrap a module in another bordered module. Sub-groups use a tier fill (`--panel-slot`) or
  spacing, not a box.

### 2. Screens and controls are different objects

A **screen** displays data: numeric readouts, curves, piano rolls, duration strips, plots, minimaps,
catalog browsers. A **control** changes something: buttons, switches, fields, sliders, knobs.

- All screens share one role, `--panel-screen` (to be added; dark maps to `--panel-well`). Do not give
  each display its own background.
- Controls sit on the control tiers (`--panel-slot`, `--chrome`) and never on the screen role.
- A screen always reads as the deepest or highest-contrast surface in its device, because it is the
  thing being looked at.

### 3. State grammar

Four control classes, each with exactly one active-state treatment. Shared primitives implement them;
pages do not restyle them.

| Class | Meaning | Active state |
| --- | --- | --- |
| Tab | One of several, mutually exclusive | Filled `--panel-body`-tier surface plus `--text`; inactive tabs are `--text-muted` |
| Switch | Independent on/off that affects the material or sound | Accent fill (`--accent`) |
| View toggle | Independent on/off that changes only the interface (show grid, follow playhead, collapse) | No fill; the icon or label changes to `--accent` |
| Action | Does something once (Play, Reset, Tidy) | Pressed state only; no persistent active look |

**Selection** of an item, such as a card on the canvas or a note in a piano roll, is an outline in
`--text`: light in dark mode, dark in light mode, so it follows the scheme without a second token.
Use a 1px border in `--text` plus a 1px outline, about two pixels in all, with no halo and no fill
change, so the item keeps its own color. A selection marquee is a 1px `--text` border over a
see-through tint (`color-mix(in srgb, var(--text) 8%, transparent)`), so what it covers stays visible.
**Focus** rings keep using the accent. Accent never encodes data (see above). Where a bar is a
different kind of surface, for example the status bar, it may collapse these distinctions, but say so
in a comment.

### 4. No decorative shadows

Dense layouts use tier fills and the `--grid` role for edges. Inner and drop shadows are not used on
panels, devices, cards or controls. Allowed: the elevation of floating surfaces (menus, popovers,
modals), and focus rings. A scroll edge is shown by clipping content, not by a fade or inset shadow.

### 5. Names and values read differently

In a parameter list or readout, the name is `--text-muted` and the value is `--text`. Module and
device titles are `--text`, not muted. Do not use accent or a category hue to tell names from values.

### 6. Studio type scale (2-tier flat)

Dense studio panels (Inspector, Outliner, Mixer, Device Chain, Arranger) use two sizes and one weight
from the canonical token ramp (`xs = 11px`, `sm = 12px`, `md = 13px`, `lg = 15px`, `xl = 18px`):

- **Primary (`md`, `13px`, `--mantine-font-size-md`)**: default body text, section headings, card
  titles, dock headers, field labels, and all 22px controls (`TextInput`, `Select`, `Button`,
  `SegmentedControl`, `Switch`, `ScrubNumber`, `Toggle`). Hierarchy comes from surface tiers,
  spacing, and `--text` vs `--text-muted`, not larger or bolder text.
- **Micro (`sm`, `12px`, `--mantine-font-size-sm`)**: compact badges and secondary metadata (`S`/`M`
  letter toggles, meter scales, dB readouts, status/ready lines, fold carets, helper descriptions,
  compact tables). `xs` (`11px`) is reserved for genuinely tiny sub-micro annotations.
- **Regular weight (`400`) by default**, with **`500` Medium** locked strictly to `--font-weight-heading` (panel/strip titles, collapsible section headers, modal/drawer titles) and `--font-weight-active` (solid filled accent buttons, active segmented-control options, selected Outliner row title, active pressed `S`/`M` letter toggles), enforced by `.stylelintrc.json` (raw `500`/`600`/`700`/`bold` remain banned in CSS modules) and `font-synthesis-weight: none` in `global.css` (`DM Mono` `500` is used only for active `S`/`M` switches; numeric readouts stay `400`).

### 7. One icon family

Icons follow `UI-RULES.md` §6 ("Pixel-exact SVG icons", GOVERNANCE-9): hand-authored SVGs in
`src/ui/Icons.tsx`, 1:1 on their `viewBox` (16×16 or 12×12; 20×20 or 24×24 only on a page that
declares the Extended tier). There is no icon library in `package.json`. Never mix filled and outline
icons in one cluster.

### Where controls may lose their outline

Control borders stay at 3:1 or more on the panel (see the targets above). A control may drop its
border only when its fill already separates it from the panel at 3:1 or more, which in practice means
filled tier controls. Text-only and icon-only buttons on a bare panel keep a visible hover and focus
state and need no border at rest.

### Review checklist

Before a theme or page change is considered done, check in both schemes:

1. Count the lines between any two adjacent regions; it should be one or none.
2. Every data display uses the screen role.
3. Every toggle fits one of the four state classes.
4. No new `box-shadow` outside floating surfaces.
5. Names and values are distinguished by text role only.

## Port rules

- Do not add hex values, raw neutral shades, arbitrary `radius`, `shadow`, `withBorder`, `styles`, or
  `classNames` to page-level Mantine components.
- Never read a fixed palette shade (`--mantine-color-blue-6`) for a mark: it is identical in light
  and dark. Use `--mark-<hue>` or a tint.
- Add a global component default only when it is genuinely universal.
- Add a shared primitive for reusable visual structure; do not turn `Card` into a universal panel
  abstraction.
- Review every theme edit in the Theme Gallery in both color schemes before using it in a port.
- A tokens object saved by the Theme Editor (`shell.theme-tokens.v1` in localStorage) overrides these
  defaults; reset it on the Theme Editor page after the baseline changes.

## Canvas diagrams

`diagram.ts` owns the shared visual contract for canvas-based tools. An applet engine emits semantic
geometry such as a primary mark, construction guide, marker, or annotation; it does not choose
colors, opacity, dash patterns, strokes, or fonts. The page supplies `resolveDiagramStyle()` to its
engine so the active shell theme remains the single rendering authority.

Tools with their own vocabulary add a dedicated resolver next to `resolveDiagramStyle` rather than
overloading it, and reuse the shared contract for anything it already decides. The Radial Growth
Tree's `resolveGrowthTreeStyle()` embeds `resolveDiagramStyle()` as `base` and draws its grid lines,
dashed guides, hover rings, and point radii from it; it adds only genuinely new roles: the O/P/Q
construction circles, tree/dead-end/branch marks, a neutral for field points, and a few ultra-faint
fills (halo, search cones) with no base analog. `resolveSolidViewStyle()` covers the 3D solid roles
(per-origin-type colors, wireframe, axis, grid).

Categorical canvas hues route through `markHue`, which reads `--mark-<hue>`. These are hex strings,
so canvas 2D, SVG and Three.js all parse them directly. Neutral roles (`dimmed`,
`default-border`, `text`) adapt per scheme and are read directly. Engines re-resolve on scheme change
via their `restyle()` hook.
