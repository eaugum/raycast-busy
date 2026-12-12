# Busy for Raycast: Generic, Store-Ready, Bookings and Widget — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Alfred-port into a generic Store-ready Busy extension with auto-discovered offices, a default office, background-fetched bookings shown in search, and a "Today's Bookings" widget.

**Architecture:** Pure logic (login parsing, membership choice, booking status, skip rules) lives in dependency-free modules under `src/lib/` and is unit-tested with `node --test`. A no-view background command (`refresh-busy-data`, `interval: "30m"`) is the only thing that switches workspaces in bulk; it writes `busy-bookings.json`. Search and widget only read that file.

**Tech Stack:** TypeScript, React, `@raycast/api` 2.16.1, `@raycast/utils`, Node 24 (`node --test`, native type stripping).

**Spec:** `docs/superpowers/specs/2026-12-12-generic-store-bookings-widget-design.md` (Norwegian). Read it before starting any task.

## Global Constraints

- `@raycast/api` ≥ 2.16.0 (widgets). `author: "eaugum"`, `license: "MIT"`.
- All UI text in US English, Title Case for titles. No external analytics.
- No Busy/Firebase secrets in code. Login only via preference `busyLogin` (type `password`, `required: true`), JSON `{ "refreshToken": string, "apiKey": string }`.
- Busy API base `https://app.busy.no/api/v1`. Workspace-scoped calls only work for the active workspace (403 otherwise).
- Search and widget never switch workspace. Only `refresh-busy-data` and explicit open/switch actions do.
- Background refresh always ends in the default office (in `finally`).
- Never show "Available". No booking now = "Not booked". Filter = "Not Booked Now".
- Skip background run if `now - lastUsedAt < 5 min`. Interval `30m`. Widget stale after 60 min.
- Pure modules (`login.ts`, `membership.ts`, `bookings-logic.ts`, `schedule.ts`) must not import `@raycast/api` or relative runtime code (only `import type`), so `node --test` can load them.

## Review Focus

1. **Expired or revoked refresh token:** search shows a failure with an action opening the README setup section; background run logs and exits without throwing a toast storm; widget shows `EmptyState` "Log in to Busy again". → test in Task 1 (`parseLogin` errors) + manual check in Task 5.
2. **Busy fails mid-loop (one office 500/timeout):** other offices still saved, that office keeps its previous data with `error`, and the run still switches back to default. → Task 3 test `refreshAll returns to default office when an office throws`.
3. **Times are UTC, displayed local:** an entry `07:00Z` shows as `08:00` on an Oslo machine; "now" comparisons use absolute instants. → Task 4 test `formats UTC entry in local time`.
4. **Default office where the person is inactive/left:** choose an active membership before falling back. → Task 2 test `skips non-active membership in default office`.
5. **Yesterday's file:** `busy-bookings.json` with an old `date` is treated as empty, never shown as today. → Task 3 test `readBookings ignores other dates`.

---

### Task 0: Branch, baseline commit, test runner

**Files:**
- Modify: `package.json` (scripts)
- Create: `test/smoke.test.ts`

- [ ] **Step 1:** Ask the user before committing (repo has no commits; everything is staged). With approval: `git commit -m "chore: baseline Alfred port"` on `main`, then `git switch -c feat/generic-store`.
- [ ] **Step 2:** Add script `"test": "node --test test/"` to `package.json`.
- [ ] **Step 3:** Create `test/smoke.test.ts` with `test("runner works", () => assert.equal(1 + 1, 2))` (`node:test`, `node:assert/strict`).
- [ ] **Step 4:** Run `npm test`. Expected: `pass 1`.
- [ ] **Step 5:** Commit `chore: add node test runner`.

### Task 1: Login preference, remove Alfred

**Files:**
- Create: `src/lib/login.ts`, `test/login.test.ts`
- Modify: `src/lib/config.ts`, `src/lib/api.ts`, `package.json` (preferences, commands)
- Delete: `src/lib/alfred.ts`, `src/import-alfred-data.tsx`

**Interfaces:**
- Produces: `parseLogin(raw: string): BusyLogin` where `interface BusyLogin { refreshToken: string; apiKey: string }`; `class LoginError extends Error`. `config.ts`: `getLogin(): BusyLogin` (reads preference, throws `LoginError`). `BUSY_APP_URL`, `BUSY_API_URL`, `FIREBASE_TOKEN_URL`, `timelineUrl()` unchanged.

- [ ] **Step 1: Failing tests** in `test/login.test.ts`:
  - `parses JSON copied from console`: `parseLogin('{"refreshToken":"r","apiKey":"k"}')` → `{ refreshToken: "r", apiKey: "k" }`.
  - `trims whitespace and surrounding quotes`: input `'  "{\\"refreshToken\\":\\"r\\",\\"apiKey\\":\\"k\\"}"  '` (a JSON string literal, as some consoles copy) → same result.
  - `rejects invalid JSON`: throws `LoginError` with message containing `"Paste the text copied from app.busy.no"`.
  - `rejects missing fields`: `'{"refreshToken":"r"}'` and `'{"refreshToken":null,"apiKey":"k"}'` throw `LoginError` mentioning the missing field name.
- [ ] **Step 2:** `npm test` → FAIL (module not found).
- [ ] **Step 3:** Implement `parseLogin` in `src/lib/login.ts` (no imports).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** In `config.ts` remove `preferences()`, `getFallbackSettings` use, `parseOffices`, `getOffices`, `officeByName`, `officeById` (Task 2 replaces them); add `getLogin()`. In `api.ts` `getAccessToken` uses `getLogin()`; cache key `source` = last 12 chars of refresh token as today. On token endpoint 400/401 throw `BusyAuthError("Busy login expired. Copy your login from app.busy.no again (see README).")`.
- [ ] **Step 6:** `package.json`: replace the three preferences with `busyLogin` (`type: "password"`, `required: true`, title `"Busy Login"`, description `"Paste the text copied from the browser console at app.busy.no. See the extension README for the one-line snippet."`). Remove the `import-alfred-data` command. Delete the two Alfred files and all imports of them (`search-users.tsx` empty view: drop the Import action).
- [ ] **Step 7:** `npx tsc --noEmit` is expected to fail only on references to removed office helpers (fixed in Task 2). `npm test` PASS. Commit `feat: single Busy login preference, drop Alfred import`.

### Task 2: Auto-discovered offices and default office

**Files:**
- Create: `src/lib/membership.ts`, `src/lib/offices.ts`, `test/membership.test.ts`
- Modify: `src/lib/api.ts`, `src/lib/store.ts`, `src/lib/busy.ts`, `src/switch-workspace.tsx`, `src/open-my-profile.tsx`, `src/search-users.tsx`, `src/review-users.tsx`, `src/add-user.tsx`, `src/manage-duplicates.tsx`

**Interfaces:**
- Consumes: `getLogin()` (Task 1).
- Produces:
  - `api.ts`: `fetchMyWorkspaces(): Promise<Office[]>` → `GET /accounts/me/users`, keep `active === true`, map `{ name: workspaceName (NFC), id: workspaceId, myUserId: userId }`. `fetchMe(): Promise<{ activeWorkspaceId?: string; canViewOthersTimeline?: boolean }>`. `fetchActiveOffice()` now resolves against `getOffices()`.
  - `offices.ts`: `getOffices(): Office[]` (sync, from Raycast `Cache` key `offices`), `ensureOffices(): Promise<Office[]>` (cache or fetch+store), `syncOffices(): Promise<Office[]>` (always fetch+store), `officeByName(name)`, `officeById(id)`.
  - `store.ts` `Database` gains `defaultOfficeId?: string`. Helpers `getDefaultOffice(db, offices, activeId?): Office | undefined` and `setDefaultOffice(db, id)`.
  - `membership.ts` (pure): `pickDefaultOfficeId(officeIds: string[], savedId?: string, activeId?: string): string | undefined` and `chooseMembership<T extends { officeId: string; active: boolean }>(ms: T[], defaultId?: string, activeId?: string): T`.
  - `busy.ts`: `preferredMembership(person, db, activeOfficeId?)` delegates to `chooseMembership` (map `active` from `m.user.lifecycle === "active"`).

- [ ] **Step 1: Failing tests** in `test/membership.test.ts`:
  - `pickDefaultOfficeId`: single office → that id; saved id present in list → saved; saved id missing from list → active; no saved, no active → first id; empty list → `undefined`.
  - `chooseMembership`: memberships A(active), B(active), default=B, active=A → B; default not among memberships, active=A → A; neither → first in given order; `skips non-active membership in default office`: default=B but B inactive, A active → A; all inactive → membership in default office.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement `membership.ts`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Implement `offices.ts` and the `api.ts` additions. Office cache is refreshed by `syncOffices()` in every full refresh and when search opens (non-blocking).
- [ ] **Step 6:** Default office: on first need, if `db.defaultOfficeId` is unset and there is more than one office, set it via `pickDefaultOfficeId(ids, undefined, activeId)` and show once a toast `"Default office set to {name}. Change it in Switch Busy Workspace."` (track with `db.defaultOfficeNotified = true`).
- [ ] **Step 7:** `switch-workspace.tsx`: offices from `ensureOffices()`; tag `"Default"` (blue) on the default; action `"Set as Default Office"` (`⌘D`) writes `db.defaultOfficeId`. `open-my-profile.tsx`: open `timelineUrl(default.id, default.myUserId)`, switching to default first via `switchOffice` (fallback: open without switching on error, as today).
- [ ] **Step 8:** Replace all remaining `getOffices` / `officeByName` imports from `config` with `offices.ts`. Search `FilterDropdown` uses `getOffices()` (cache). `buildPeople` default param stays `getOffices()`.
- [ ] **Step 9:** Migration check: offices in `busy-db.json` are keyed by name. Load the user's real DB in a scratch script and confirm every key in `db.offices` matches a `workspaceName` from `/accounts/me/users`; if a name differs, add a one-time rename in `loadDatabase` keyed by workspace id (`db.officeIdsByName` from `refreshedAt` context) — only if needed.
- [ ] **Step 10:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` PASS. Manual: `npm run dev`, Switch Busy Workspace shows 4 offices from Busy and sets default. Commit `feat: discover offices from Busy, default office`.

### Task 3: Background refresh and bookings store

**Files:**
- Create: `src/lib/schedule.ts`, `src/lib/bookings-store.ts`, `src/refresh-busy-data.tsx`, `test/schedule.test.ts`, `test/bookings-store.test.ts`
- Modify: `src/lib/api.ts`, `src/lib/busy.ts`, `package.json` (replace `refresh-users` command)
- Delete: `src/refresh-users.tsx`

**Interfaces:**
- Produces:
  - Types (in `bookings-store.ts`, exported as `type`):
    ```ts
    interface BookingEntry { id: string; userId: string; start: string; stop: string; minutes: number; projectId?: string; description?: string }
    interface DayCapacity { capacityHours: number; bookedHours: number; onLeave: boolean; dayStart?: string; dayLengthHours?: number }
    interface OfficeBookings { fetchedAt: string; error?: string; othersHidden: boolean; entries: BookingEntry[]; mine: BookingEntry[]; capacity: Record<string, DayCapacity>; projects: Record<string, string> }
    interface BookingsFile { date: string; fetchedAt: string; offices: Record<string, OfficeBookings> } // key = workspace id
    ```
  - `api.ts`: `fetchWorkspaceEntries(wsId, date)`, `fetchMyEntries(userId, date)` (both `fromDate=date&toDate=date+1`), `fetchPlannerDay(wsId, date)` (`dataType=hours&groupBy=users`), `fetchProjects(wsId): Promise<Record<string,string>>`. 403 → throw `BusyNoAccessError`.
  - `bookings-store.ts`: `localDate(d: Date): string` (YYYY-MM-DD local), `readBookings(file: string, today: string): BookingsFile | undefined` (pure fs read; returns `undefined` on missing/corrupt/other date), `writeBookings(file, data)` (atomic tmp+rename), `detectOthersHidden(entries: {userId:string}[], myUserId: string, canViewOthers?: boolean): boolean` (true if `canViewOthers === false`, or entries non-empty and all are mine).
  - `schedule.ts` (pure): `shouldSkipBackground(lastUsedAt: number | undefined, now: number): boolean` (skip if `< 5*60_000` ago).
  - `busy.ts`: `refreshAll(opts: { onProgress?, background: boolean }): Promise<{ failed: string[] }>` — replaces `refreshAllOffices`/`runRefreshAll`; per office: switch → users (existing `applyOfficeUsers`) → projects, entries, mine, planner → merge into file; `finally` switch to default office. `markUsed()` writes `Cache` key `lastUsedAt = Date.now()`. Lock via `Cache` key `refreshLock` (timestamp, stale after 2 min).
- [ ] **Step 1: Failing tests:**
  - `schedule.test.ts`: skip at 4:59 min; run at 5:00; run when `undefined`.
  - `bookings-store.test.ts` (use `os.tmpdir()`): round-trip write/read; `readBookings ignores other dates`; corrupt JSON → `undefined`; `detectOthersHidden`: `canViewOthers false` → true; all entries mine → true; mixed → false; empty entries with `canViewOthers` undefined → false.
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** implement both modules (`bookings-store.ts` imports only `node:fs`/`node:path`). **Step 4:** PASS.
- [ ] **Step 5: Failing test** `test/refresh.test.ts` → `refreshAll returns to default office when an office throws`. To keep it testable, put the loop in `src/lib/refresh-loop.ts` as `runRefreshLoop(offices: Office[], defaultId: string, deps: { switchTo(o): Promise<void>; fetchOffice(o): Promise<void>; onError(o, e): void }): Promise<string[]>` (pure, deps injected). Test: office 2 of 3 throws → returns `[name2]`, `switchTo` last called with default, offices 1 and 3 fetched. Also: `switchTo` for default throws in `finally` → error propagates after recording failures.
- [ ] **Step 6:** Implement `runRefreshLoop`, then `refreshAll` in `busy.ts` using it. On failure for an office keep previous `OfficeBookings` and set `error`. `BusyNoAccessError` on entries/planner → `othersHidden: true`, keep `mine`.
- [ ] **Step 7:** `src/refresh-busy-data.tsx` (no-view): `if (environment.launchType === LaunchType.Background && shouldSkipBackground(cache lastUsedAt, Date.now())) return;` then `refreshAll({ background })`. Toasts only when user-launched; background logs `console.error`. Manifest: name `refresh-busy-data`, title `"Refresh Busy Data"`, description `"Fetch people and today's bookings from every Busy office, then return to your default office."`, `mode: "no-view"`, `interval: "30m"`.
- [ ] **Step 8:** Call `markUsed()` at the start of every view/no-view command except background launches of `refresh-busy-data`.
- [ ] **Step 9:** Verify `toDate` exclusivity and pagination on a real busy day: scratch script compares `fetchWorkspaceEntries` count with planner `totalHours` sum for the active office; if they disagree, find the paging params in the Busy web bundle (`hourEntries` with `limit`/`offset`/`page`) and loop. Record the finding in a code comment on `fetchWorkspaceEntries`.
- [ ] **Step 10:** tsc, lint, test clean. Manual: run "Refresh Busy Data", confirm `busy-bookings.json` has 4 offices and Busy ends in default office. Commit `feat: background refresh of people and today's bookings`.

### Task 4: Booking status logic

**Files:**
- Create: `src/lib/bookings-logic.ts`, `test/bookings-logic.test.ts`

**Interfaces:**
- Consumes: `BookingEntry`, `DayCapacity` types (Task 3, `import type`).
- Produces:
  ```ts
  type PersonStatus =
    | { kind: "booked"; entry: BookingEntry; label: string; until: string }
    | { kind: "notBooked" } | { kind: "onLeave" } | { kind: "none" };
  personStatus(entries: BookingEntry[], cap: DayCapacity | undefined, now: Date, projects: Record<string,string>): PersonStatus
  dayTimeline(entries: BookingEntry[], projects: Record<string,string>): { time: string; label: string; detail?: string; isNow: boolean }[]  // sorted by start; time "HH:MM–HH:MM" local
  entryLabel(e: BookingEntry, projects: Record<string,string>): string   // project name, else description, else "Booked"
  summarizeMyDay(entries: BookingEntry[], caps: DayCapacity[], now: Date, projects: Record<string,string>): { now?: { label: string; until: string }; next?: { label: string; at: string }; bookedHours: number; capacityHours: number }
  ```
- [ ] **Step 1: Failing tests** (fix `TZ=Europe/Oslo` via `process.env.TZ` at file top):
  - `booked now`: entry 08:00Z–11:00Z, now 09:00Z → `kind "booked"`, `until "12:00"`, label = project name.
  - `formats UTC entry in local time`: `dayTimeline` time for 07:00Z–08:30Z → `"08:00–09:30"`.
  - `not booked within working hours`: no entry at now, cap `dayStart "08:00:00"`, `dayLengthHours 8`, now 10:00 local → `notBooked`.
  - `none outside working hours`: now 19:00 local → `none`; weekend with `capacityHours 0` → `none`; no cap → `none`.
  - `on leave wins`: `onLeave: true` → `onLeave` even with entries.
  - `summarizeMyDay` merges two offices' caps (capacity = max, booked = sum of entry minutes / 60), picks next upcoming entry, `bookedHours 6.5` for entries totalling 390 min.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5:** commit `feat: booking status logic`.

### Task 5: Bookings in search

**Files:**
- Modify: `src/search-users.tsx` (split detail into `src/components/person-detail.tsx` if it grows past ~150 lines)

**Interfaces:**
- Consumes: `readBookings`, `localDate` (Task 3), `personStatus`, `dayTimeline` (Task 4), `preferredMembership` (Task 2), `refreshAll`, `markUsed`.

- [ ] **Step 1:** Load bookings with `usePromise(() => readBookings(file, localDate(new Date())))`. If `undefined` and no full refresh has ever run (`Cache` key `everRefreshed` unset), call `refreshAll({ background: false })` once with toast `"Fetching all offices…"`, then revalidate. Keep today's live refresh of the active office's users on open (no switching). If the file is older than 2 h, treat background refresh as off and show bookings only for offices whose `fetchedAt` is < 2 h old.
- [ ] **Step 2:** Status per person from the chosen membership's office (`preferredMembership`). Row accessories, detail closed: booked → `{ text: label }` + `{ text: "until HH:MM" }`; notBooked → `{ text: "Not booked", color SecondaryText }`; onLeave → `{ tag: { value: "On leave", color: Purple } }`; none → nothing; then office tags as today. Detail open: one icon accessory `Icon.CircleFilled` tinted Yellow (booked) / SecondaryText (notBooked) / Purple (onLeave).
- [ ] **Step 3:** Detail panel: before the separator add "Today" section: `Now` label, one `Label` per `dayTimeline` row (`title` time, `text` label · detail), `Booked` `"x of y h"`, `Bookings Updated` time. `othersHidden` for that office (and person not me) → single label `"No access to bookings in {office}"`. Office `error` → `"Could not fetch {office}"`.
- [ ] **Step 4:** Filter dropdown item `"Not Booked Now"` (value `notBookedNow`): people whose status kind is `notBooked`.
- [ ] **Step 5:** `⌘R` action title `"Refresh All Offices"` calls `refreshAll({ background: false })`.
- [ ] **Step 6:** Manual check in `npm run dev`: row shows project + until for a booked colleague; "Not booked" for others in working hours; expired login (paste garbage into preference) shows failure toast with action "Open Setup Guide" (`Action.OpenInBrowser` to README anchor on GitHub or `openExtensionPreferences`). tsc/lint/test clean. Commit `feat: show today's bookings in search`.

### Task 6: Today's Bookings widget

**Files:**
- Create: `src/widgets/todays-bookings.tsx`
- Modify: `package.json` (`widgets` array)

**Interfaces:**
- Consumes: `readBookings`, `localDate`, `summarizeMyDay`, `getOffices`, `loadDatabase`, `getDefaultOffice`, `timelineUrl`.

- [ ] **Step 1:** Manifest `widgets: [{ "name": "todays-bookings", "title": "Today's Bookings", "description": "Your Busy bookings for today: what you are on now, what is next and how much of the day is booked.", "interval": "5m" }]`.
- [ ] **Step 2:** Component: read file; `mine` entries from all offices + caps for my user ids → `summarizeMyDay`. Render `Widget.Stats` items in order: (1) value now label or `"Free now"`, title `"Now · until HH:MM"` / `"Not booked"`; (2) value next label or `"Nothing more today"`, title `"Next · HH:MM"`; (3) value `"6.5 h"`, title `"of 7.5 h booked"`, `fraction` booked/capacity (omit if capacity 0). Each item `id` `now`/`next`/`booked`; `isStale` + tooltip `"Updated HH:MM"` when `fetchedAt` older than 60 min.
- [ ] **Step 3:** Card actions: `"Open My Timeline"` (`Action.OpenInBrowser`, default office) first, `"Refresh Busy Data"` (`launchCommand({ name: "refresh-busy-data", type: LaunchType.UserInitiated })`). Action handlers call `markUsed()`.
- [ ] **Step 4:** `Widget.EmptyState`: no login/`LoginError` → `"Add your Busy login"` with `openExtensionPreferences` action; no file → `"No bookings fetched yet"` with refresh action.
- [ ] **Step 5:** Manual: `npm run dev`, Manage Widgets → add, check at quarter and half width. tsc/lint/build clean. Commit `feat: Today's Bookings widget`.

### Task 7: Store readiness

**Files:**
- Modify: `package.json`, `README.md`, `.gitignore` (if needed)
- Create: `CHANGELOG.md`, `help.md`, `media/` (README images), `metadata/` (screenshots)

- [ ] **Step 1:** Manifest: description `"Find colleagues in Busy, see what they are booked on today and open their timeline in the right workspace."`; `disabledByDefault: true` on `review-users`, `add-user`, `manage-duplicates`; check all titles Title Case and descriptions US English; `"platforms": ["macOS"]`; remove `subtitle: "Busy"` only if lint complains.
- [ ] **Step 2:** README (English): what it does; Setup (open app.busy.no → Developer Tools → Console → paste the snippet from the spec → paste into "Busy Login"; manual fallback via Application → Local Storage keys `refresh_token`, `firebase_api_key`); Default office; Background refresh (switches Busy workspace briefly every 30 min, pauses 5 min after use, toggle in Raycast Settings → Extensions → Busy → Refresh Busy Data); "Not booked" meaning; Privacy (data only stored locally in Raycast's support folder; login is sent only to Busy and Google's token service); Troubleshooting (login expired → copy again; "No access to bookings" = your Busy role). Placeholder image refs in `media/` that the user fills.
- [ ] **Step 3:** `help.md`: the 4 setup steps only. `CHANGELOG.md`: `## [Initial Version] - {PR_MERGE_DATE}` with feature bullets.
- [ ] **Step 4:** Icon check: `assets/icon.png` is 512×512 and readable on dark and light (`sips -g pixelWidth -g pixelHeight assets/icon.png`). If not, tell the user; do not invent a logo.
- [ ] **Step 5:** `npm run build` and `npm run lint` with zero errors. `npm test` PASS.
- [ ] **Step 6:** Hand to the user: screenshots must be taken by them with Raycast "Capture Window → Save to Metadata" using non-sensitive data (2000×1250, 3–6, one theme). Publishing (`npm run publish`) only after the user says so.
- [ ] **Step 7:** Commit `docs: README, help, changelog for Store`.
