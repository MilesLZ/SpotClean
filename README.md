# SpotClean

A tiny PWA that sits on top of Spotify (Premium) and makes finding new music faster.
Static files, no build step, no backend required.

| Button | What it does |
|---|---|
| **Banish** | Removes the song from every playlist you can edit, verifies it's gone, then skips. Hold to confirm (configurable). Undoable. |
| **Keep** | Adds to Liked Songs. Optional follow-ups: skip, remove from chosen playlists, enlist to quick targets. Press again to un-like. |
| **Enlist** | One tap adds to your *quick targets*; the ▾ opens a searchable checklist. The button shows which playlists already hold the song. |
| **Flight** | "Maybe mode": plays N snippets (default 3 × 10 s at 20 / 60 / 80 %), pauses, gives you 20 s to decide, then skips (or banishes / keeps / waits, your choice) and carries on with the next song. |
| **Taster** | Same procedure for the current song only, with its own optional settings. Resumes where you were. |
| **Undo** | Undoes Banish, Keep and Enlist (any entry from the history sheet). |

Plus: playlist-membership chips (tap to remove), shuffle/repeat, scrubber with snippet markers, device picker,
swipes on the album art, keyboard shortcuts (`?` for the list), searchable settings with presets,
and a power button that makes SpotClean fully hands-off.

## Setup (5 minutes)

1. Create an app at <https://developer.spotify.com/dashboard>. Add a **Redirect URI**:
   - local: `http://127.0.0.1:8080/` (Spotify no longer accepts `localhost`)
   - hosted: your exact URL, e.g. `https://<you>.github.io/SpotClean/`
2. Run locally with `npm start` (any static host works too, e.g. GitHub Pages from the repo root).
3. Open the app, paste the **Client ID**, connect. Install it ("Add to Home Screen" / "Install app").

Note: Spotify apps in *development mode* only work for users you add under **User Management**, which is fine for personal use.

## Cross-device sync (optional)

Settings, the undo history and the Flight / power state sync through a ~60-line Cloudflare Worker
(`worker/`, free tier, one Durable Object per Spotify user; your Spotify token is the login).

```bash
cd worker && npx wrangler deploy
```

Paste the resulting URL into **Settings → Sync & device → Sync server URL** on each device. Swipes, animation and
haptics stay per-device. Without a URL everything still works, just per device.
Flight's timing engine runs on *one* device at a time (the one that switched it on); others show "take over".

## Things worth knowing

- **Playlist membership** is indexed locally (Spotify has no "which playlists hold this track" API). The first scan
  takes a moment; later ones only re-read playlists whose snapshot changed. Rescan from Settings if you edit elsewhere.
- **Banish** only touches playlists you own or collaborate on, minus any in "Never remove from". Undo re-adds the
  song at the *end* of each playlist (Spotify can't restore the old position).
- **Flight on a phone** needs the screen on (a wake lock is requested); browsers throttle background pages.
- **Brings-to-front shortcut**: browsers can't register global hotkeys. Workaround: the installed desktop PWA is
  *focus-existing*, so any OS shortcut that launches it raises the window (Windows: shortcut → "Shortcut key";
  macOS: Shortcuts/Automator/Raycast "open app"). It also registers `web+spotclean:` and `?do=` links, so tools like
  AutoHotkey, Stream Deck or iOS Shortcuts can trigger actions: `…/?do=keep`, `?do=banish` (still asks to confirm),
  `?do=flight`, `?do=undo`, `?do=next`, `?do=playpause`, `?do=taster`.
- Spotify's endpoint names changed in 2026 (`/tracks` → `/items`, `/me/tracks` → `/me/library`); the client tries the
  new form and falls back to the legacy one automatically.

## Dev

```bash
npm test                          # engine/actions tests against an in-memory Spotify simulator (test/sim.js)
node test/smoke.mjs ./shots       # UI smoke test with screenshots (needs `npm start` on :8080 and Playwright)
```
