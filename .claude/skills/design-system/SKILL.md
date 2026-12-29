---
name: design-system
description: RelayOps design tokens and UI component specifications for Tailwind CSS v4. Use when creating or changing colours, typography, spacing, radii, shadows, or shared components such as buttons, inputs, cards, tables, modals, dropdowns, navigation and status badges, and whenever styling anything in frontend/.
---

# RelayOps design system

The single source for visual values and shared component behaviour. For screen composition use `frontend-design`; for code structure use `frontend-quality`.

## Rules

1. Style with the semantic tokens below. No raw hex values, and no default palette classes such as `bg-slate-100` or `text-blue-600`.
2. Look in `frontend/src/components/ui/` before styling anything. Extend a component there instead of copying its classes.
3. Add a variant only for a second real use. Add a token only when no existing one fits, and update this file in the same change.
4. Tokens switch between light and dark by themselves, so components do not need `dark:` classes.

## Tokens

They are defined in `frontend/src/app/globals.css`, and only there. Dark is the default. `<html data-theme="light">` selects light, which people choose in the account menu; the choice is stored in the browser.

### Colour use

| Token | Use |
| --- | --- |
| `canvas`, `surface`, `sunken` | Page; panels and overlays; table headers, wells and hover fills |
| `line`, `line-strong` | Decorative dividers; borders of inputs and controls |
| `ink`, `ink-muted`, `ink-subtle` | Main text; secondary text; metadata and placeholders |
| `accent`, `accent-soft` | Links, focus, selection and the current navigation item. Not for decoration. |
| `accent-solid`, `on-accent` | Primary button and its text |
| `info` | Running and waiting, neutral notices |
| `success`, `warning`, `danger` | State only, each with its `-soft` background |
| `danger-solid`, `on-danger` | Final destructive button and its text |

Changed colours must keep 4.5:1 contrast for text on every background it appears on, and 3:1 for control borders. Compute it; do not estimate.

### Typography

| Class | Weight | Use |
| --- | --- | --- |
| `text-display` | 600, `tracking-tight` | Rare: a single key figure or onboarding title |
| `text-title` | 600, `tracking-tight` | Page title, one per page |
| `text-heading` | 600 | Section, card and dialog titles |
| `text-body` | 400, or 500 for labels | Default |
| `text-code` | 400, `font-mono` | IDs, URLs, payloads |
| `text-caption` | 400 or 500 | Metadata, badges, table headers |

Use weights 400, 500 and 600 only. Add `tabular-nums` to numbers that are compared. Inputs use 16 px text on touch layouts, which prevents iOS from zooming.

### Website

Pages in `app/(marketing)` are always dark (`.site`) and have their own larger scale: `text-hero`, `text-section`, `text-lead` and `text-prose`, with the class `display` (Archivo) for headlines. The button size `xl` is for the website only. Do not use these in the application.

- Drawings come from `features/marketing/art/iso.js`: `Block`, `Wire`, `Dots` and `Layer` inside `Art`. Green marks the one thing that a drawing is about.
- Motion follows scrolling, in CSS. Anything that moves by itself for more than five seconds needs a pause button.

### Spacing, radius, elevation

- Use Tailwind's 4 px scale, limited to `1 2 3 4 6 8 12 16`. Within a group use 1 to 3, between groups 4 to 6, between sections 8 to 12.
- Page padding: `px-4` on mobile, `md:px-6`, `xl:px-8`.
- `rounded-control` for buttons and inputs, `rounded-card` for panels, `rounded-overlay` for dialogs, `rounded-full` for badges and avatars.
- Elevation means "above the page". Panels use a `line` border and no shadow; `shadow-raised` is for sticky or draggable elements, and `shadow-overlay` for menus and dialogs.
- Layers: sticky `z-10`, navigation drawer `z-30`. Native dialogs and popovers use the browser's top layer and need no `z-index`.

## Components

Shared components live in `frontend/src/components/ui/`, one per file, with named exports. They accept `className` for outside layout such as margin and width, pass other props to the native element, and hold no business logic or data fetching.

### Button

| Variant | Style |
| --- | --- |
| `primary` | `bg-accent-solid text-on-accent`, one per view |
| `secondary` | `border border-line-strong bg-surface text-ink` |
| `ghost` | Transparent, `hover:bg-sunken` |
| `danger` | `bg-danger-solid text-on-danger`, for the final destructive step only |

- Sizes: `sm` 32 px, `md` 36 px (default), `lg` 44 px for touch layouts.
- `type="button"` by default. A control that navigates is a `Link` with button styling.
- Pending: keep the width and label, show a spinner, set `aria-busy`, and block repeat submission.
- Explain why a button is disabled, or keep it enabled and explain on click.

### Input, select, textarea

- 36 px high. The `.control` class in `globals.css` holds the shared style; utilities can override its size.
- `FormField` links the label, control, hint and error with `htmlFor` and `aria-describedby`.
- Labels are always visible; a placeholder is an example, not a label.
- Invalid: `border-danger`, `aria-invalid`, and a message under the field. Validate on blur and on submit, not on first keystroke.

### Card

`border border-line bg-surface rounded-card p-4 md:p-6`. Use one for a separate object or group. Do not nest cards or wrap a page's only content in one.

### Table

- Real `table` markup with `th scope="col"`, and a caption or `aria-label`.
- Header: `text-caption font-medium text-ink-muted bg-sunken`. Rows: 48 px, `border-b border-line`, `hover:bg-sunken`.
- Sortable headers contain a button, and the `th` has `aria-sort`.
- The table scrolls inside its own `relative overflow-x-auto` container. Without `relative`, hidden labels in cells widen the page.
- Loading, empty and error states render inside the table frame.

### Modal

- Native `<dialog>` with `showModal()`, which supplies focus containment, Escape and the backdrop. Label it with its heading.
- Widths: 400 px for confirmation, 560 px for forms. Longer tasks get a page.
- Focus the first field, or the safe action when confirming something destructive. Return focus on close.
- Ask before discarding unsaved input.

### Dropdown

- Use a native `select` for choosing a value in a form.
- An action menu uses the `popover` attribute, `role="menu"`, arrow keys, Home, End, type-ahead, Escape and focus return.
- `w-56 bg-surface border border-line rounded-overlay shadow-overlay p-1`, items 32 px.
- Destructive items come last, after a divider.

### Navigation

- Sidebar: 240 px, `bg-canvas` with a `line` border on the right. Items are 36 px with a 20 px icon and label.
- Active item: `bg-sunken font-medium text-ink` and `aria-current="page"`.
- Organization switcher at the top of the sidebar, account menu in the header. Below 768 px, the navigation opens in a dialog.
- Active items also have an `accent` bar at the start.
- Provide a skip link to the main content. Pages below a list have breadcrumbs.

### Status indicator

One `StatusBadge` component owns this mapping. Never recreate it in a feature.

| Status | Colour | Lucide icon |
| --- | --- | --- |
| `queued` | `ink-muted` on `sunken` | `Clock` |
| `running` | `info` on `info-soft` | `LoaderCircle` |
| `waiting` | `info` on `info-soft` | `Hourglass` |
| `succeeded` | `success` on `success-soft` | `CircleCheck` |
| `failed` | `danger` on `danger-soft` | `CircleX` |
| `cancelled` | `ink-muted` on `sunken` | `Ban` |
| `skipped` | `ink-muted` on `sunken` | `SkipForward` |
| `expired` | `warning` on `warning-soft` | `TriangleAlert` |

Workflows, integrations and invitations have their own rows in the component.

Always show the icon and the word. Unknown values fall back to the `queued` colours with the raw text, so a new API status does not break the page. The spinner stops under `prefers-reduced-motion`.

### Other shared components

`PageHeader`, `Section`, `Card`, `StatCard`, `FilterDropdown`, `SearchInput`, `Pagination`, `EmptyState`, `ErrorState`, `ErrorMessage`, `Notice`, `LoadingSkeleton`, `ConfirmDialog`, `KeyValueEditor`, `SecretInput`, `Time`, `CopyField`, `JsonView` and `toast`. Read the comment at the top of each before writing something similar.

In class names, `hidden md:inline-flex` does not hide a button that sets `inline-flex` itself. Use `max-md:hidden`.

## Dependencies

`lucide-react` for icons, `@xyflow/react` for the workflow canvas only. Ask before adding any other UI, chart or class-name library, and say what the native approach cannot do.
