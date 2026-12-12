# Busy for Raycast

A Raycast port of the Alfred Busy workflow.

## Commands

| Command | What it does |
| --- | --- |
| Search Busy Users | Find a person (also by former name or user ID) and open their timeline. Switches Busy workspace first when needed. The active office is fetched live every time the search opens. |
| Open My Busy Profile | Opens your own timeline in the active workspace. Give it a hotkey (the Alfred one was ⌘B). |
| Switch Busy Workspace | Change the active Busy workspace. |
| Refresh Busy Users | Fetches users from every office, then switches back to the office you started in. |
| Review Busy Users | Go through users per office: keep them (they leave the queue) or hide them. |
| Add Busy User | Add a person by hand. |
| Busy Duplicates | People with the same name in several offices, hand merges, and names kept apart. |
| Import Alfred Busy Data | Imports users, hidden users, merge rules and former names from the Alfred workflow. |

In the search: `↵` open, `⌘O` open in another office, `⌥↵` open without switching, `⌘D` details,
`⌘⇧C` copy IDs, `⌘⇧U` copy timeline URL, `⌃H` hide or show again, `⌘⇧M` merge with another person, `⌘R` refresh all, `⌘N` add user.

## Setup

1. `npm install && npm run dev`
2. Login and offices are read from the Alfred workflow's `prefs.plist` (Alfred's workflow folder or
   `~/Downloads/Alfred-Busy`) the first time, and saved to `settings.json` (mode 600) in Raycast's support folder.
   Preferences you fill in win over these:
   - **Busy Refresh Token** and **Firebase API Key**: from Local Storage at app.busy.no (`refresh_token`, `firebase_api_key`).
   - **Offices**: `Name=WorkspaceID:YourUserID`, comma-separated, e.g. `Oslo=2263:25602, Riga=2642:25603`.
3. Run **Import Alfred Busy Data** once for users, hidden users and merges, or **Refresh Busy Users**.

Data is stored in Raycast's support folder (`busy-db.json`, `user_change_log.jsonl`).
Hiding someone only changes your local list, never Busy.
