# Busy for Raycast

Find colleagues in [Busy](https://app.busy.no), see what they are booked on today and open their timeline in the right workspace (office).

> **Unofficial.** This extension is not affiliated with or endorsed by Busy. It uses the same API as the Busy web app, with your own login, and shows only what your Busy account is allowed to see.

## What it does

- **Search Busy Users**: search people across all your offices, also by former name or user ID. Each person shows what they are booked on right now ("Project X until 15:30"), "Not booked" or "On leave". Press `⌘D` for details, including a timeline of their day. Use the dropdown filter "Not Booked Now" to see who has nothing booked at the moment. `↵` opens the person's timeline and switches Busy workspace first when needed.
- **Today's Bookings** (widget): your own bookings today, what you are on now, what is next and how much of the day is booked.
- **Open My Busy Profile**: opens your own timeline in the active workspace. Give it a hotkey in Raycast.
- **Switch Busy Workspace**: change the active Busy workspace. Use `⌘D` to set the default office.
- **Refresh Busy Data**: fetches people and today's bookings from every office in the background (see below).
- **Review Busy Users**, **Add Busy User**, **Busy Duplicates**: tools for tidying your local list. These are disabled by default; enable them in Raycast Settings → Extensions → Busy.

Useful shortcuts in the search: `⌘O` open in another office, `⌥↵` open without switching, `⌘R` refresh all offices, `⌘⇧C` copy IDs, `⌘⇧U` copy timeline URL.

## Setup: logging in

Busy has no public login for extensions, so you copy your session from the browser once. It takes about a minute.

1. Open [app.busy.no](https://app.busy.no) in your browser and sign in as usual.
2. Open Developer Tools (Safari: enable the Develop menu in Settings → Advanced first; Chrome: `⌥⌘J`) and go to the **Console**.
3. Paste this line and press Enter. It copies your login to the clipboard:

   ```js
   copy(JSON.stringify({ refreshToken: localStorage.refresh_token, apiKey: localStorage.firebase_api_key }))
   ```

4. Open any command in this extension. Raycast asks for **Busy Login**: paste the clipboard text there.

If you cannot use the console, copy the two values by hand: in Developer Tools open **Application → Local Storage → app.busy.no** (Safari: Storage → Local Storage) and read `refresh_token` and `firebase_api_key`. Then paste this JSON, filled in, into Busy Login:

```json
{ "refreshToken": "…", "apiKey": "…" }
```

The login is stored in Raycast's encrypted preferences. Treat it like a password: anyone with it can read what you can read in Busy.

## Default office

The first time, the office that is active in Busy is used as your default office. Change it any time in **Switch Busy Workspace** with the "Set as Default Office" action (`⌘D`). Background refresh always ends in your default office.

## Background refresh

**Refresh Busy Data** runs every 30 minutes and fetches people and today's bookings for every office, so search is fast and works offline-ish. To read another office it must switch your active Busy workspace, which it does briefly for each office and then back to your default office. If you have Busy open in the browser, you may see the workspace change in the browser too. The refresh skips itself when you used the extension in the last 5 minutes.

To turn it off: Raycast Settings → Extensions → Busy → Refresh Busy Data. After a Store install it stays off until you have run the command once. Search does a full fetch the first time you open it.

## "Not booked" does not mean available

Most people do not book themselves in Busy. "Not booked" only means there is no booking right now, not that the person is free. "On leave" comes from leave or absence registered in Busy.

## Privacy

- People and bookings are stored only on your Mac, in Raycast's support folder for this extension (`busy-db.json`, `busy-bookings.json` and `user_change_log.jsonl`). Nothing is sent to the author or any third party.
- Your login is sent only to Busy (`app.busy.no`) and to Google's Firebase token service (`securetoken.googleapis.com`), which Busy uses to refresh sessions.
- Hiding or merging people changes only your local list, never Busy.

## Troubleshooting

- **Login expired or "unauthorized"**: sign in to app.busy.no again, repeat the console step and paste the new text into Busy Login.
- **"No access to bookings in {office}"**: your Busy role in that office cannot see other people's bookings. People still show up; only the booking status is missing.
- **Everything looks old**: press `⌘R` in the search to refresh all offices, or run Refresh Busy Data.
- **The Busy workspace changed on its own**: that is the background refresh. Turn it off in the extension settings if you dislike it.
