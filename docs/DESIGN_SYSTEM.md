# Design System

**Brand status (D-015): PROVISIONAL.** No official Al Wasl Dome logo or brand guide was supplied in Phase 00.
`public/branding/` stays empty until official, authorized assets are provided. No logo will be recreated or approximated.

## 1. Direction
Premium enterprise operations software: dense but calm, high contrast, fast. Reference qualities: clear hierarchy,
data-first layouts, restrained color with yellow as a **signal**, not a background.
Avoid: gradients, glassmorphism, oversized radii, decorative motion, card-in-card nesting, generic "AI dashboard" look.

## 2. Tokens (CSS variables, Tailwind v4 `@theme`)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--brand` | #F5D900 | #F5D900 | primary action fill, active nav indicator, focus accents |
| `--brand-foreground` | #101010 | #101010 | text on yellow (contrast 13.42:1 ✔ AAA) |
| `--background` | #FFFFFF | #101010 | app background |
| `--surface` | #F7F7F8 | #18181A | panels, table headers |
| `--border` | #E4E5E7 | #2A2B2E | |
| `--foreground` | #101010 | #F5F5F5 | body text |
| `--muted-foreground` | #5E636B | #8C929B | secondary text (#8C929B on white is 3.13:1 — **fails AA for body text**; light mode uses #5E636B at 6.05:1. #8C929B on #101010 is 6.07:1 ✔) |
| `--success` / `--warning` / `--danger` / `--info` | to define with AA checks | | statuses |

Rules: yellow is never used for text on white (contrast 1.42:1); yellow text on black is 13.42:1 ✔. Booking calendar status colors must be
distinguishable without color (pattern/icon) for color-blind users.

Radius: 6px controls, 8px panels. Spacing: 4px base scale. Elevation: borders over shadows.

## 3. Typography
Latin + Arabic pairing with OFL licenses, e.g. **Inter** (Latin) + **IBM Plex Sans Arabic** or **Noto Kufi/Sans Arabic**
(final choice D-015 after brand review). Tabular numerals for money and times. Minimum 14px body in dashboards; 16px on customer portal.

## 4. RTL & localization
- `dir` from locale; Tailwind logical utilities (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`).
- Icons with direction (chevrons, arrows) mirrored; calendars keep time axis consistent and are tested in RTL.
- Numerals: Western Arabic digits (0–9) by default in both locales for operational clarity (configurable) — confirm with client.
- Currency: `Intl.NumberFormat(locale, {style:'currency', currency:'AED'})`; dates in Asia/Dubai.

## 5. Core components (Phase 01 unless noted)
App shell (collapsible sidebar, top bar with venue switcher, locale/theme toggles, user menu) · Permission-aware nav ·
Command palette (⌘K / Ctrl+K) · Keyboard shortcuts registry (`?` to show) · Data table (TanStack v9: sort, filter,
column visibility, saved views, export) · Form primitives (RHF + Zod, bilingual errors) · Confirmation dialog (typed
confirmation for destructive/financial actions) · Toasts · Skeletons · Empty states · Error boundary states ·
Money input (integer fils under the hood) · Date/time pickers (Asia/Dubai) · Status badges.
Phase 02/03: **Resource calendar** (resources as columns, 30-min rows, drag-to-create, live via Realtime,
conflict-safe: UI never assumes success until DB confirms) · Reception quick-book drawer.
Phase 09: chart kit on Recharts with accessible tables behind every chart.

## 6. Reception speed targets
- Walk-in booking + cash in ≤ 30 s, ≤ 6 interactions, fully keyboard operable.
- Customer search by phone digits with instant results.
- Calendar day view loads < 1 s on venue Wi-Fi.

## 7. Accessibility
WCAG 2.2 AA target: focus visible, keyboard paths, labels, `aria-live` for booking results, reduced-motion respected,
contrast-checked tokens. Axe checks in Playwright.


## Enterprise Typography, Status Badges & Data Table Standards

All CRM tables, badges, dates, and financial figures follow these mandatory rules (implemented in `src/components/ui/primitives.tsx` and `src/components/ui/data-table.tsx`):

- **Typography scale**: Page titles `28px` (`PageHeader`), section titles `18px`, card titles `15px–16px`, table headers `12px` uppercase (`whitespace-nowrap`), table cells `13.5px`, secondary captions `12px`, status badges `11px`, KPI values `28px–32px` with `tabular-nums`.
- **Single-line cells**: Table headers, status badges, dates, and currency amounts must never wrap across multiple lines (`whitespace-nowrap shrink-0`). Truncation (`TruncatedText`) is used only when the full value is recoverable via tooltip or detail view.
- **Compact status badges (`StatusBadge`)**: `22px` height, `8px` horizontal padding, `11px` medium font, optional `6px` status dot, restrained semantic tints. Al Wasl yellow (`#FFDD00`) is reserved for primary actions and active navigation — never neutral status badges.
- **Dates (`DateCell`)**: Render user-friendly single-line dates (e.g. `29 Nov 2026`) in `Asia/Dubai` timezone — never raw `YYYY-MM-DD` strings in operational tables.
- **Financial values (`CurrencyCell`)**: Format AED consistently (`AED 2,850.00`), right-aligned (`text-end`), `tabular-nums`, distinguishing confirmed zero balances from unavailable (`—` with tooltip).
- **Table density & scrolling**: Standard rows `60px` (`h-[60px]`), optional compact `48px` (`h-12`), sticky headers, optional sticky primary identifier column, internal horizontal scroll container (`overflow-x-auto`) with zero page-level overflow.
- **Academy logos**: `38×38px` square container in table rows, `object-contain`, centered padding, neutral white background, automatic initials fallback.


## Layout Stability & Interaction Rules

Every dashboard and CRM component must adhere to zero-shift interaction rules:

- **Zero hover layout shifts**: Hover, focus, and selection states may only change color, background, border color, opacity, or subtle shadow — never width, height, padding, margin, border thickness, or scale (`transition-all` and `hover:scale-*` are forbidden on operational cards).
- **Floating chart tooltips**: Chart hover/focus tooltips must render in an absolute overlay (`pointer-events-none`) above the plot area. Never conditionally mount an in-flow info bar above or below a chart on hover.
- **Aligned operational columns**: Side-by-side desktop dashboard columns use `items-stretch` with flex column children so adjacent sections (e.g. Live Booking Calendar beside Live Pitch Status + Booked Value Trend) align cleanly at both top and bottom edges.
- **Shared controls & thin scrollbars**: Use `SegmentedControl` (`src/components/ui/segmented-control.tsx`) for `7D/30D/90D` and `Day/Week` toggles (`focus-visible` ring only), and `.alwasl-scroll` (`6px` thin scrollbar + `scrollbar-gutter: stable`) on internal scrolling panels and calendars.
- **Human-readable axes & availability**: Display formatted dates (`29 Nov`) and currency (`AED 1,050`) on chart axes, and concise single-line availability (`Opens at 8:00 AM`, `Available now`, `Booked until 9:00 PM`) without truncating short facility names (`Pitch 1`, `Pitch 2`, `Pitch 3`).

## Global Overlay & Z-Index Architecture

All overlays use CSS custom property layers defined in `src/app/globals.css` to guarantee predictable stacking and zero accidental overlap:

| Layer Token | Value | Usage |
|---|---|---|
| `--z-sticky` | `10` | Sticky table headers and calendar time columns |
| `--z-header` | `20` | Global sticky application header |
| `--z-tooltip` | `25` | Floating chart and UI tooltips (`pointer-events-none`) |
| `--z-sidebar-backdrop` | `35` | Mobile navigation sidebar backdrop |
| `--z-sidebar` | `40` | Navigation sidebar |
| `--z-drawer` | `45` | Portal slide-over drawers (Al Wasl Intelligence drawer below `2xl`, Booking Detail drawer) |
| `--z-popover` | `50` | Portal dropdown menus, comboboxes, popovers (Radix `Portal`) |
| `--z-modal` | `60` | Modal dialogs and Command Palette (`DialogContent`) |
| `--z-toast` | `70` | Toast notifications and skip-to-content focus links |

### AI Assistant Placement Rules
- **No floating launcher buttons**: Never render a `position: fixed` chatbot bubble over charts, tables, calendar grids, or controls.
- **Global header & sidebar triggers**: Al Wasl Intelligence is toggled from the compact header control (`data-testid="header-intelligence-trigger"`) and the Command Center sidebar item (`data-testid="sidebar-intelligence-trigger"`), backed by a single shared `IntelligenceProvider`.
- **Responsive docking**: Wide desktops (`>= 1536px` / `2xl`) dock a dedicated `328px` workspace panel beside the dashboard; smaller viewports open an accessible portal drawer (`max-w-[360px]`) that unmounts completely when closed (zero invisible overlays), dismisses on `Escape` or backdrop click, and restores keyboard focus to its triggering button.

## Al Wasl Guide (Interactive Product Tours & Training)

Every new CRM module released in future phases MUST satisfy these permanent Al Wasl Guide requirements:
- **Stable semantic targets**: Annotate principal page headers, filters, tables, calendars, and primary action groups with `data-tour="<target-id>"` registered in `src/modules/guide/types.ts` (`TOUR_TARGETS`). Never target generated Tailwind classes, fragile DOM positions, or translated text.
- **Typed registry & i18n parity**: Register module tutorials in `src/modules/guide/registry.ts` with explicit `requiredPermissions`, `availability`, and bilingual `en`/`ar` keys verified by `tests/unit/guide.test.ts` and `pnpm i18n:check`.
- **Safe non-mutating automation**: Automated tours and Presentation Mode may only invoke allowlisted safe UI actions (`SafeTourAction`) and must never create, modify, or confirm production bookings, payments, refunds, payouts, or notifications.
- **No floating launchers**: Trigger guides strictly via the global header Help & Training menu (`data-tour="guide-button"`), first-login post-MFA welcome dialog, or the Training Center (`/app/training`).
