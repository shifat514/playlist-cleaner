# Playlist Cleaner

A Chrome extension (Manifest V3, vanilla JS, no API keys) that injects a floating panel into YouTube playlist pages, letting you bulk-remove videos using composable filters — no backend required.

---

## Features

### Composable filters (combine with AND)

| Filter | What it does |
|---|---|
| **Title contains** | Live keyword search — list narrows as you type |
| **Year added (from / to)** | Range filter on the year extracted from "Added" metadata |
| **Duration** | Shorts (≤60s) · Clips (1–5 min) · Medium (5–20 min) · Long (>20 min) |
| **Channels** | Multi-select from every channel in the loaded playlist |

Filters narrow the **visible list** and stack with AND. Example: type "music" + year 2024–2024 + pick 3 channels → only those videos appear.

### Selection & removal

| Action | What it does |
|---|---|
| **Select visible** | Checks every video currently matching all active filters |
| **Clear selection** | Unchecks everything |
| **Bulk Remove** | Simulates three-dot → "Remove from playlist", 350–550 ms between each removal |

Selection is **sticky across filter changes** — accumulate across multiple match-sets before removing.

### Other

- **Auto load-all** — on open, automatically scrolls `ytd-continuation-item-renderer` into view (YouTube's IntersectionObserver target) to force all lazy-loaded batches to render
- **Playlist switcher** — switch between any of your playlists (including Watch Later) from a dropdown in the panel header
- **Playlist picker** — clicking the toolbar icon on any non-playlist YouTube page opens a searchable overlay listing all your playlists
- **Draggable panel** — drag by the header to reposition
- **Ownership check** — panel only appears if YouTube's edit controls are present (logged in, own the playlist)

---

## Installation

> The extension is not on the Chrome Web Store yet — install it manually in under a minute.

### Step 1 — Download the code

**Option A: Git**
```bash
git clone https://github.com/shifat514/playlist-cleaner.git
```

**Option B: ZIP**
1. Go to [github.com/shifat514/playlist-cleaner](https://github.com/shifat514/playlist-cleaner)
2. Click the green **Code** button → **Download ZIP**
3. Extract the ZIP — you'll get a `playlist-cleaner` folder

### Step 2 — Load into Chrome

1. Open Chrome and go to `chrome://extensions`
2. Toggle **Developer mode** on (top-right corner)

   ![Developer mode toggle in the top-right of chrome://extensions]

3. Click **Load unpacked**
4. Select the `playlist-cleaner` folder (the one containing `manifest.json`)
5. The extension icon appears in your Chrome toolbar

   > If you don't see the icon, click the puzzle piece 🧩 in the toolbar and pin **Playlist Cleaner**

### Step 3 — Use it

- **On a playlist you own:** visit `youtube.com/playlist?list=...` — the panel opens automatically in the top-right corner
- **On any other YouTube page:** click the toolbar icon to open the playlist picker and jump to a playlist

That's it. No account, no API key, no login to anything other than YouTube itself.

> **Keeping it updated:** when new changes are pushed here, re-download/pull the folder and click the refresh icon on the extension card in `chrome://extensions`.

> **Firefox:** `about:debugging` → **This Firefox** → **Load Temporary Add-on** → select `manifest.json`. Note the extension resets on browser restart in Firefox until it's signed.

---

## Typical workflows

### Delete all short clips from 2024

1. Set **Year added** from `2024` to `2024`
2. Set **Duration** to `Shorts (≤60s)`
3. Click **Select visible** — only 2024 shorts are checked
4. Click **Remove Selected** and confirm

### Delete everything from specific channels

1. Click **Any channel ▾** to open the channel picker
2. Check the channels you want to remove
3. Click **Select visible**
4. Click **Remove Selected**

### Layered removal (music videos from 2023–2024)

1. Type `official` or `lyrics` in **Title contains**
2. Set year range `2023` – `2024`
3. **Select visible** → Remove
4. Clear filters, adjust, repeat to catch more

---

## Demo

```
┌─────────────────────────────────────────┐
│ PLAYLIST CLEANER                      ✕ │
│   My Favourites                         │
├─────────────────────────────────────────┤
│ SWITCH PLAYLIST  [📋 Switch playlist…]  │
├─────────────────────────────────────────┤
│ FILTERS — combine to narrow the list    │
│  Title: [contains…              ]       │
│  Year added: [from] — [to  ]            │
│  Duration:  [any              ▾]        │
│  Channels:  [Any channel ▾] [Clear]     │
│  ┌──────────────────────────────────┐   │
│  │ 🔍 Search channels…             │   │
│  │ ☑ Lofi Girl (142)               │   │
│  │ ☐ Fireship (38)                 │   │
│  │ ☐ Veritasium (21)               │   │
│  └──────────────────────────────────┘   │
├─────────────────────────────────────────┤
│ 142 selected  45 of 844 match           │
│ [Select visible] [Clear]  [↓ Refresh]   │
├─────────────────────────────────────────┤
│  ☑ lofi hip hop radio 🎵      live      │
│  ☑ Study with me — rain sounds  2:14:03 │
│  ...                                    │
├─────────────────────────────────────────┤
│  [🗑 Remove Selected (142)]             │
└─────────────────────────────────────────┘
```

---

## Limitations & notes

- **Lazy-loaded playlists** — The panel auto-scrolls to trigger all video batches on load, but very large playlists (1000+) may take several seconds. Hit **↓ Refresh** if the count seems low.
- **"Added" year filter** — YouTube shows relative dates ("2 years ago") rather than exact dates. The extension parses what's visible; if no date text is present, that video won't match year filters.
- **Rate limiting** — Removals are spaced ~400–550 ms apart. For very large batches (500+), consider splitting into multiple sessions.
- **YouTube DOM changes** — The extension reads and clicks YouTube's DOM directly. If YouTube updates its page structure, selectors may need updating.

---

## File structure

```
playlist_cleaner/
├── manifest.json   — MV3 config; matches https://www.youtube.com/*
├── background.js   — Service worker; handles toolbar icon click → PLC_TOGGLE message
├── content.js      — Entry point; handles SPA navigation, routes to panel or picker
├── panel.js        — Composable filter engine, panel UI, playlist library fetch, removal logic
├── styles.css      — Panel CSS (scoped under #plc-panel) + picker overlay
└── README.md       — This file
```

---

## Contributing

PRs welcome. Potential improvements:

- Persist filter presets in `chrome.storage.local`
- Export selected video list before removing (as CSV / clipboard)
- Undo last removal batch via YouTube's own history API
