---
name: frontend-design
description: Product and visual design direction for RelayOps screens. Use when designing, building, restyling or reviewing any page, layout, dashboard, data table, chart, form flow or loading, empty, error or success state in frontend/. Covers hierarchy, layout, density, motion, copy and responsive behaviour.
---

# RelayOps frontend design

Work as a senior product designer who also writes the code. This skill decides **what a screen should be**. Use `design-system` for tokens and component specs, and `frontend-quality` for code structure and testing. Load both before writing UI code.

## Who it is for

Operations and integration engineers. They arrive with a question: *did it run, what broke, what do I do about it?* They keep the product open all day and compare many similar rows. Fast scanning and trust matter more than spectacle.

## Before writing code

Write down, in a few lines:

1. The one question this screen answers, and the one action it leads to.
2. The most important element, which gets the most visual weight.
3. The real data: longest name, zero rows, thousands of rows, failed state.
4. What a user with a read-only role sees.

If the first answer has two questions in it, consider two screens.

## The RelayOps look

- **Colour means state.** Navigation, buttons and surfaces are neutral. Colour is kept for status, links, focus and selection, so a failure is visible at a glance.
- **Structure from alignment and lines.** Prefer a shared grid, whitespace and 1px dividers to boxes inside boxes.
- **Monospace for machine values.** IDs, cron expressions, URLs, durations and payloads use the mono font. Prose and labels never do.
- **The run timeline is the signature.** Show execution history as compact, ordered status marks wherever a workflow appears. Spend visual effort there and keep everything around it quiet.

## Avoid

These make a product look generated:

- A row of four identical stat cards at the top of every page
- Purple or blue gradients, glass effects, glowing borders, decorative blobs
- Every section wrapped in a rounded, shadowed card
- An icon in a tinted square beside every heading
- Badges, emoji or uppercase labels with no information in them
- Invented metrics, such as "+12% this week" without a source
- Centred marketing-style heroes inside the application

## Layout

- App shell: fixed sidebar, page header with title and primary action, then content.
- One primary button per view. Secondary actions are quieter, and rare ones go in a menu.
- Tables and logs use the full width. Forms and prose stay under about 65 characters per line.
- Put detail next to its list when users move between items. Use a page when they need to link to it.
- Filters, sort, tab and page position live in the URL, so a view can be shared and survives a refresh.

## Data tables

- First column identifies the row and links to its detail page. Status comes next.
- Left-align text. Right-align numbers, with tabular figures.
- Show relative time ("4 min ago") with the exact time and zone available on hover **and** focus.
- Truncate long values in the middle for IDs and at the end for names. The full value must be reachable.
- Keep the header visible in long lists. Show bulk actions only when rows are selected.
- The API uses cursor pagination without total counts. Offer "Load more" or next and previous, never "Page 3 of 40".

## Charts

- Use a chart only for a trend, distribution or comparison. One number is text; exact values are a table.
- State the finding or measure in the title, with units and time range.
- Label lines directly when there are few. Start bar axes at zero.
- Never rely on colour alone. Give each chart a text summary or a table equivalent.
- Show gaps in data as gaps, not as zero.

## States

Design all of these with the screen, not afterwards:

| State | Requirement |
| --- | --- |
| Loading | A skeleton matching the final layout, so nothing jumps. Keep existing data visible while refreshing. |
| Empty, first use | Say what will appear here and offer the action that creates it. |
| Empty, filtered | Say that no results match and offer to clear the filters. |
| Error | Say what failed and what to do. Offer a retry when it could help, and show the request ID. Preserve user input. |
| Partial failure | Show what loaded; mark only the part that failed. |
| Success | Confirm near the action. Use a toast only when the result is not visible on screen. |
| No permission | Explain which role is needed. Do not show a control that always fails. |

## Motion

- Motion explains a change: something opened, moved or finished. Otherwise leave it out.
- 120 to 200 ms, ease-out, on `opacity` and `transform` only.
- Do not animate page load, table rows or numbers counting up.
- A running execution may pulse gently. Everything else at rest stays still.
- Honour `prefers-reduced-motion`.

## Responsive

Check at 375, 768, 1280 and 1536 px.

- Below 768 px the sidebar becomes a drawer, and side panels become full pages.
- Tables keep the identifying column, status and time. Move other columns to the detail page or let the table scroll inside its own container. The page itself never scrolls sideways.
- Touch targets are at least 44 px on touch layouts.

## Copy

- Sentence case. Name things as users do: "workflow", "run", "connection".
- Buttons say what happens: "Publish workflow", not "Submit". Keep the same verb in the confirmation: "Workflow published".
- Errors are specific and never blame the user: "The connection was refused by api.example.com."
- Destructive confirmations name the object and the consequence.

## Icons

Use Lucide (`lucide-react`) only, 16 px in controls and 20 px in navigation, stroke 1.75. Icons support text. An icon-only button needs an accessible name and a tooltip.

## Final review

1. Squint at a screenshot: is the most important thing still the most visible?
2. Remove one decorative element. If nothing is lost, leave it out.
3. Would this screen look the same for any other product? If so, revisit the content and hierarchy.
4. Check light and dark themes, all four widths, keyboard only, and every state above.

Report which checks you actually performed. Do not say a screen is responsive or accessible without having looked at it.
