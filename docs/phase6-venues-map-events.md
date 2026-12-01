# Phase 6 completion on Web: venues, in-record map, conference/offsite mode

Covers tracker rows P6-03, P6-04 and P6-08. All three call the API endpoints documented in
`whisper-platform-api/docs/api-contracts.md` under `/api/v1/locations`.

## What changed

- **P6-03 Saved venues** (`VenuePanel.tsx`): save a venue from one of your own loaded snapshots (stored at approximate
  precision), list and delete venues, and ask for suggestions. Suggestions list only your own saved venues near the
  snapshot and are applied only when you click "Use this venue". There is no outside geocoder.
- **P6-04 In-record map** (`LocationMap.tsx`): a tile-free SVG plot of start and end with scale bar, north marker,
  uncertainty circles for approximate points and straight-line distance. Viewing it loads nothing from a map provider.
  "Open in a map app" first shows the disclosure; the OpenStreetMap links appear only after that. Search results use a
  confirm dialog with the same wording.
- **P6-08 Conference and offsite mode** (`EventsPanel.tsx`): create an event (conference or offsite, up to 31 days, with
  a time zone), attach or remove the loaded meeting, and read a per-day briefing. Only meetings you attach are included.
- **Fix:** device-location snapshots now send `captured_at` from the browser position timestamp. The API rejects
  device-location snapshots without it, so GPS capture would previously have failed validation.

## Verification performed

`tsc --noEmit`, `eslint src` and `next build` pass. `LocationMap` was server-rendered for the `ok`, `no_location` and
`consent_required` statuses and asserted to contain no provider URL before the user opts in.

## Not verified

Browser behavior against a live API (the Playwright e2e suite was not run) and the visual layout on narrow screens.
