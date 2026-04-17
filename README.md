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

## How to Install (without Chrome Web Store)

1. **Clone or download this repo**

   ```
   git clone https://github.com/you/playlist-cleaner.git
   ```
   Or download as a ZIP and extract it.

2. **Open Chrome Extensions**

   Navigate to `chrome://extensions`.

3. **Enable Developer Mode**

   Toggle **Developer mode** on (top-right corner).

4. **Load the extension**

   Click **Load unpacked** and select the folder containing `manifest.json`.

5. **Navigate to a playlist you own**

   Open any `youtube.com/playlist?list=...` URL. The panel appears automatically — or click the toolbar icon to toggle it.

> **Firefox**: Use `about:debugging → This Firefox → Load Temporary Add-on` and select `manifest.json`. MV3 support in Firefox is still maturing; some interactions may differ.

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
