---
name: frontend-quality
description: Engineering standards for the RelayOps Next.js frontend. Use when writing, refactoring, reviewing or testing JavaScript in frontend/, including components, hooks, data fetching, forms, error handling, accessibility, rendering performance and frontend tests.
---

# RelayOps frontend quality

How frontend code is built and verified. How it is put together is in `docs/FRONTEND_ARCHITECTURE.md`. For visual decisions use `frontend-design`; for tokens and shared components use `design-system`.

## Fixed constraints

- JavaScript only: `.js` files, no TypeScript, no `.ts` or `.tsx`. Describe non-obvious props with JSDoc.
- Next.js App Router and Tailwind CSS. Import from `src` with `@/`.
- Business rules live in `backend/`. The frontend displays, collects and requests. Do not add API route handlers, database access or queues to `frontend/`.
- **Next.js here may differ from what you remember.** Read `frontend/AGENTS.md`, then the relevant page in `frontend/node_modules/next/dist/docs/app/` before using a framework API. Ignore the TypeScript tabs in those docs.

Behaviour confirmed for the installed version (16.5):

- `error.js` is a Client Component and receives `error` and `retry`.
- `cacheComponents` is on. Data fetching is dynamic unless marked `use cache`, and dynamic parts need a `Suspense` boundary.
- Recently visited pages are hidden, not unmounted. Their state survives navigation, so close dialogs and menus and clear sensitive fields explicitly.

Recheck these after upgrading Next.js.

## Structure

```
frontend/src/
  app/                 routes only: page, layout, loading, error, not-found
  components/ui/       design-system components, no business knowledge
  components/          shared compositions, such as the app shell
  features/<name>/     components, hooks and API calls for one feature
  hooks/               hooks used by two or more features
  lib/                 API client, formatting, small utilities
```

- Dependencies go one way: `app`, `features`, `components`, `lib`. Features do not import each other's internals.
- Create a folder when its first file exists.
- Files use `kebab-case.js`, components `PascalCase`, hooks `useCamelCase`.

## Components

- Server Components by default. Put `"use client"` on the smallest part that needs state, effects or browser APIs.
- One responsibility each. Split when a component both fetches and handles complex interaction, or when it is hard to name. Length alone is not a reason.
- Prefer composition with `children` to a growing list of boolean props.
- Extract shared code on the second or third real use.

## State and hooks

- Compute derived values while rendering. Do not mirror props or other state with an effect.
- Effects synchronize with something outside React. Clean up timers, listeners and requests.
- Keep state in the lowest common owner, and shareable view state (filters, tabs, sort, cursor) in the URL.
- Write a hook when stateful logic is reused, or when naming it makes a component clearer.

## API access

All requests go through one client in `src/lib/`. Components never call `fetch` directly. The client:

- reads the base URL from `NEXT_PUBLIC_API_URL`
- unwraps `{ data, meta }`, and turns `{ error }` into an `ApiError` with `status`, `code`, `message`, `details` and `requestId`
- handles network failure, timeouts and non-JSON responses
- keeps the access token in memory, never in `localStorage`, `sessionStorage` or a URL
- on 401, refreshes once and repeats the request once, sharing a single refresh between concurrent requests. Refresh tokens rotate, so parallel refreshes would look like token theft and end the session.

The contract is in `docs/API_DESIGN.md`. If the UI needs something the API lacks, raise it; do not invent an endpoint or leave mock data in place.

Hiding a control by role is for usability. The API enforces permissions. Clear all cached organization data when the user switches organization or logs out.

Everything named `NEXT_PUBLIC_*` is public. Never put a secret there.

## Errors and async states

| Failure | Handling |
| --- | --- |
| `VALIDATION_ERROR` | Map `details` to fields, focus the first invalid one, keep all input |
| 401 after refresh | Go to login, then return to the same page |
| 403 | Explain what is not permitted |
| 404 | `not-found.js` |
| 409 `REFRESH_CONFLICT` | Another tab refreshed the session: retry the refresh once |
| 409 | Explain the conflict and offer to reload; never overwrite silently |
| 429 | Say when to retry, using `Retry-After` |
| Network, 5xx | Offer retry and show `requestId` |
| Rendering error | Nearest `error.js` |

- Branch on `code`, never on `message`.
- Every async view handles loading, empty, error and success. Do not swallow errors in an empty `catch`.
- Ignore or abort outdated responses when inputs change.
- Use optimistic updates only when the change is easy to undo and failure is visible.

## Accessibility

Target WCAG 2.2 AA.

- Use native elements first: `button` for actions, `a` for navigation, `label`, `table`, `dialog`. No clickable `div`.
- One `h1` per page, ordered headings, and `header`, `nav` and `main` landmarks.
- Everything works by keyboard with visible focus. Overlays return focus when closed.
- Announce async results with `role="status"`, and urgent errors with `role="alert"`.
- State is never shown by colour alone. Images have `alt`, which is empty when decorative.
- Usable at 200% zoom, and at 320 px wide.

## Performance

- Measure before optimizing, and report numbers when claiming an improvement.
- Send less JavaScript first: keep client boundaries small, and load heavy client-only parts such as editors and charts on demand.
- Avoid request waterfalls: start independent requests together, and stream slow sections behind `Suspense`.
- Use `next/image` and `next/font`. Reserve space for content that arrives later.
- Use stable IDs as list keys. Virtualize only when a list is measurably slow.
- Add `memo`, `useMemo` and `useCallback` for a measured problem, not by default.

## Testing

**Jest** and React Testing Library run through `next/jest`. Tests are in `frontend/tests/`. `helpers/app.js` has a fake API at the level of `fetch`, so the real client is tested too, and `renderApp` for a role and an address. An unknown route answers 404.

- Test what users do and see. Query by role and label, not by class or test ID.
- Cover logic, forms, permissions, and the loading, empty, error and success states.
- Mock at the network boundary, using response shapes from `docs/API_DESIGN.md`. `workflow-model.test.js` checks definitions with the backend's own schema, so `backend/node_modules` must be installed.
- Jest does not support `async` Server Components. Keep logic out of them, and cover them with end-to-end tests once a tool is agreed.
- Avoid large snapshots. A bug fix starts with a failing test.

## Before finishing

```bash
cd frontend
npm run lint
npm run build
npm test
```

Then open the page in a browser and check the console, keyboard use, narrow and wide layouts, and the failure states. Report what ran and what did not. A successful build does not show that the interface works.
