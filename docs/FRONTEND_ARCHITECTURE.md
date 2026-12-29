# Frontend Architecture

The frontend is a Next.js application (App Router, JavaScript, Tailwind CSS). It has no server-side logic of its own: the browser calls the API, and the API decides everything.

## Structure

```
frontend/src/
  app/(marketing)/   website, static
  app/(product)/     sign-in and application: metadata, layouts and one feature component per page
  components/ui/     design system
  components/        application shell
  features/<name>/   auth, organizations, overview, workflows, workflow-editor,
                     integrations, executions, team, settings, marketing
  hooks/             useUrlState, useApiForm
  lib/               API client, session, permissions, formatting
  lib/api/           one file per API domain
frontend/tests/
```

`/` is the website, and `/o` leads to the last organization. Pages of an organization are below `/o/<slug>`. The organization is part of the address, so links can be shared, and two tabs can show two organizations. Filters and sorting are in the address as well.

## Sessions

- The access token is kept in memory, never in browser storage. The refresh token is an `HttpOnly` cookie that scripts cannot read.
- **Pages are protected in the browser.** The refresh cookie belongs to the API and is limited to `/api/v1/auth`, so the Next.js server never receives it and cannot know who is signed in. Until the session is known, a skeleton is shown. This is for convenience: the data is protected by the API.
- A 401 leads to one refresh, which all waiting requests share, and one repetition. Refresh tokens work once, so a second refresh at the same time would look like theft. If another tab was faster, the API answers `REFRESH_CONFLICT` and the client tries again.
- When the API cannot be reached, nobody is signed out.
- After login, only addresses inside the application are followed.
- Signing out clears all cached data.

## Data

TanStack Query caches responses. All keys of an organization start with its ID, so that leaving it drops its data. Changes refresh what they affect. Running executions are read every 1.5 seconds, waiting ones every 5.

Controls are hidden by role with `useOrganization().can(...)`. The table of permissions is a copy of the backend's, and a test compares them.

## Workflow editor

The API stores nested steps: a condition contains its branches, and what follows it runs after either branch. The canvas shows a graph, where both branches lead to the same next step. **Only the API's format is stored.** `workflow-editor/model/` converts between them:

| File | Purpose |
| --- | --- |
| `graph.js` | Definition to graph and back, automatic layout, insertion, deletion, connection |
| `step-forms.js` | Steps to form values and back |
| `definition-schema.js`, `validate.js` | The API's rules, with messages for people |
| `templates.js` | `{{references}}` |

- **Not every graph can be nested.** The graph is converted, converted back and compared. A connection that would be lost is reported at its step, so nothing is saved that differs from the canvas.
- **Validation runs twice.** The editor checks while someone works, the API when they save. If the API refuses, its error is shown at the step and field. Tests compare both sets of rules.
- **Positions are not saved**, because the API has no field for them. Steps are arranged automatically. Dragging lasts until the page is loaded again.
- **Drafts must be valid to be saved**, because the API refuses others.
- **Conflicts:** the editor keeps the revision that it loaded. If someone else has saved since, the API refuses, and the person chooses which version to keep.
- **Runs** use the published version of an active workflow, never the draft. The run dialog says which version, and offers to publish and activate first.
- Connections can also be made in the settings panel, without dragging. This serves keyboards and phones.

## Executions of an organization

The API lists executions for one workflow at a time. The overview and the history combine the lists of up to 20 workflows, active ones first, in exact order. If there are more workflows, or more than 100 executions of one in the chosen period, the page says what its numbers cover.

## What the API does not offer yet

These are missing or limited in the interface for this reason:

| Missing in the API | Effect |
| --- | --- |
| Executions and totals of a whole organization, filter by time | Combined in the browser, as described above |
| Search and sorting of workflows, last execution in the list | Done in the browser; one request per visible workflow |
| Node positions, drafts that are not valid | See the workflow editor |
| Versions of a workflow | Older versions cannot be viewed or restored |
| Changing name, email or password | The profile is read-only |
| List of sessions, ending other sessions | Only this session can be ended |
| Deleting an organization, transferring it in one step | Owners can appoint other owners |
| Restarting a failed execution | A new run has to be started |
| OAuth 2.0 authorization | Access tokens are pasted, and expire |

## Website

- The two route groups share fonts and colours, but no code: the website loads neither the API client nor the session.
- The website is always dark. The class `.site` sets the dark values of the same tokens.
- **Demos show real rules.** The sample workflow is checked by the editor's own validation, the queue uses the worker's states, and invented data is labelled as a sample.
- `features/marketing/art/` holds the drawings: `iso.js` turns boxes and lines into isometric SVG, `scenes.js` composes them. `demos/globe.js` draws the globe with the coastlines of Natural Earth, which are in the public domain.
- **Motion is CSS**, mostly tied to scrolling with `animation-timeline`. A browser without it shows finished, still pages. Only the globe and the demos use JavaScript, and only while visible. People who ask for reduced motion get none, and the globe can be paused.
- `workflow-editor.png` is a picture of the real editor with sample data. Take a new one when the editor changes visibly.
- `/contact` exists only if `NEXT_PUBLIC_CONTACT_EMAIL` is set.

## Content security policy

`next.config.mjs` sends it with every page. See [SECURITY_AUDIT.md](SECURITY_AUDIT.md#frontend) for what it can and cannot do.

## Configuration

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Address of the API |
| `NEXT_PUBLIC_SITE_URL` | Address of the website, for previews and the sitemap |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Optional. Shown on `/contact` |

All are public and fixed when the application is built. `NEXT_PUBLIC_API_URL` is the address of the API, and is fixed when the application is built. `FRONTEND_URL` of the API must be the address of the frontend. Both must share a registrable domain; see [SECURITY.md](DEPLOYMENT.md#production-first-setup).

## Tests

`npm test` covers the API client, sessions, route protection, permissions, workflows, the editor and its model, integrations, executions, team, navigation and the website. The API is replaced at the level of `fetch`.
