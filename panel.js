/**
 * panel.js — Playlist Cleaner core logic.
 *
 * Exposes:
 *   window.PlaylistCleaner.init()        — full panel on a playlist page
 *   window.PlaylistCleaner.togglePicker() — lightweight picker on other pages
 */
window.PlaylistCleaner = (function () {
  'use strict';

  // ─── State ───────────────────────────────────────────────────────────────

  let videos  = [];
  let panelEl = null;
  let removing = false;

  // ─── Utilities ───────────────────────────────────────────────────────────

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const jitter = base => base + Math.floor(Math.random() * 200);

  function parseDurationStr(str) {
    if (!str) return null;
    const parts = str.trim().replace(/[^\d:]/g, '').split(':').map(Number);
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] || null;
  }

  function textFrom(root, ...sels) {
    for (const s of sels) {
      const el = root.querySelector(s);
      if (el?.textContent.trim()) return el.textContent.trim();
    }
    return '';
  }

  function escapeHTML(s) { return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function escapeAttr(s) { return s.replace(/"/g,'&quot;'); }
  function pressEscape() {
    document.dispatchEvent(new KeyboardEvent('keydown',
      { key:'Escape', code:'Escape', keyCode:27, bubbles:true }));
  }

  // ─── JSON extraction helper ───────────────────────────────────────────────

  /**
   * Extract a JavaScript variable assigned as a JSON object from raw page text.
   * Uses a brace-counting state machine to find the exact end of the object,
   * which avoids the ambiguity of greedy/lazy regex on large payloads.
   */
  function extractJSONVar(text, varName) {
    const marker = varName + ' = ';
    const start = text.indexOf(marker);
    if (start === -1) return null;
    let i = start + marker.length;
    if (text[i] !== '{') return null;
    let depth = 0, inStr = false, esc = false;
    const jsonStart = i;
    for (; i < text.length; i++) {
      const c = text[i];
      if (esc)          { esc = false; continue; }
      if (c === '\\' && inStr) { esc = true;  continue; }
      if (c === '"')    { inStr = !inStr; continue; }
      if (inStr)        continue;
      if (c === '{')    depth++;
      else if (c === '}') { if (--depth === 0) { i++; break; } }
    }
    try { return JSON.parse(text.slice(jsonStart, i)); } catch { return null; }
  }

  // ─── Playlist library fetch ───────────────────────────────────────────────

  /**
   * Fetch /feed/library (same-origin, no auth needed) and return all of the
   * logged-in user's playlists including Watch Later.
   */
  async function fetchPlaylistsFromLibrary() {
    try {
      const resp = await fetch('/feed/library', { credentials: 'include' });
      if (!resp.ok) return [];
      const text = await resp.text();
      const data = extractJSONVar(text, 'var ytInitialData');
      if (!data) return [];

      const seen = new Set();
      const playlists = [];

      // Always prepend Watch Later (special playlist with fixed ID "WL")
      seen.add('WL');
      playlists.push({ name: '⏱ Watch Later', url: '/playlist?list=WL' });

      walkForPlaylists(data, playlists, seen);
      return playlists;
    } catch {
      return [];
    }
  }

  function walkForPlaylists(obj, out, seen, depth = 0) {
    if (depth > 50 || !obj || typeof obj !== 'object') return;

    if (Array.isArray(obj)) {
      for (const item of obj) walkForPlaylists(item, out, seen, depth + 1);
      return;
    }

    // Classic grid layout
    if (obj.gridPlaylistRenderer) {
      const r = obj.gridPlaylistRenderer;
      const id   = r.playlistId;
      const name = r.title?.runs?.[0]?.text || r.title?.simpleText;
      if (id && name && !seen.has(id)) {
        seen.add(id);
        out.push({ name, url: '/playlist?list=' + id });
      }
      return;
    }

    // Newer "lockup" card layout
    if (obj.lockupViewModel) {
      const r = obj.lockupViewModel;
      const id   = r.contentId;
      const name = r.metadata?.lockupMetadataViewModel?.title?.content;
      const type = r.contentType || '';
      if (id && name && type.includes('PLAYLIST') && !seen.has(id)) {
        seen.add(id);
        out.push({ name, url: '/playlist?list=' + id });
      }
      return;
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') walkForPlaylists(val, out, seen, depth + 1);
    }
  }

  // ─── Ownership detection ─────────────────────────────────────────────────

  function userOwnsPlaylist() {
    const headerSels = [
      'ytd-playlist-header-renderer #edit-buttons',
      'ytd-playlist-header-renderer ytd-button-renderer[button-renderer]',
      'ytd-playlist-header-renderer button[aria-label*="Edit"]',
      'ytd-playlist-header-renderer yt-icon-button[aria-label*="Edit"]',
    ];
    if (headerSels.some(s => document.querySelector(s))) return true;
    return document.querySelectorAll(
      'ytd-playlist-video-renderer ytd-menu-renderer yt-icon-button'
    ).length > 0;
  }

  // ─── Video scraping ──────────────────────────────────────────────────────

  function scrapeVideos() {
    return Array.from(
      document.querySelectorAll('ytd-playlist-video-renderer')
    ).map((el, index) => {
      const titleEl = el.querySelector('#video-title');
      const title = titleEl?.textContent.trim() || '(Unknown)';
      const url   = titleEl?.href || '';

      const durationText = textFrom(el,
        '.badge-shape-wiz__text',
        'ytd-thumbnail-overlay-time-status-renderer span[aria-label]',
        'ytd-thumbnail-overlay-time-status-renderer span',
        'span.ytd-thumbnail-overlay-time-status-renderer'
      );
      const durationSecs = parseDurationStr(durationText);
      const channel  = textFrom(el, '#channel-name a', '#byline-container #text a', 'ytd-channel-name a');
      const metaText = textFrom(el, '#video-info', '.ytd-playlist-video-renderer #metadata');
      const yearAdded = extractYear(metaText);

      return {
        el, index, title, url,
        durationText: durationText || '—',
        durationSecs, channel, metaText, yearAdded,
        selected: false,
      };
    });
  }

  function extractYear(text) {
    if (!text) return null;
    const explicit = text.match(/\b(20\d{2})\b/);
    if (explicit) return parseInt(explicit[1], 10);
    const yearsAgo = text.match(/(\d+)\s+year/i);
    if (yearsAgo) return new Date().getFullYear() - parseInt(yearsAgo[1], 10);
    return null;
  }

  // ─── Composable filters ──────────────────────────────────────────────────
  //
  // Filters narrow the *visible* video list. They combine with AND, so typing
  // "music" + channel=VEVO + year 2024-2024 shows exactly "2024 music videos
  // from VEVO". Selection is independent: click "Select all visible" to tag
  // the current match-set for removal, adjust filters, repeat, then Remove.

  const filterState = {
    keyword: '',
    yearFrom: null,
    yearTo: null,
    duration: '',
    channels: new Set(),
  };

  function durationMatches(bucket, secs) {
    if (secs === null) return false;
    switch (bucket) {
      case 'short':  return secs > 0 && secs <= 60;
      case 'clip':   return secs > 60 && secs <= 300;
      case 'medium': return secs > 300 && secs <= 1200;
      case 'long':   return secs > 1200;
    }
    return true;
  }

  function matchesFilter(v) {
    if (filterState.keyword && !v.title.toLowerCase().includes(filterState.keyword)) return false;

    const year = v.yearAdded;
    if (filterState.yearFrom !== null && (year === null || year < filterState.yearFrom)) return false;
    if (filterState.yearTo   !== null && (year === null || year > filterState.yearTo))   return false;

    if (filterState.duration && !durationMatches(filterState.duration, v.durationSecs)) return false;
    if (filterState.channels.size > 0 && !filterState.channels.has(v.channel)) return false;
    return true;
  }

  function visibleVideos() {
    return videos.filter(matchesFilter);
  }

  function resetFilterState() {
    filterState.keyword = '';
    filterState.yearFrom = null;
    filterState.yearTo = null;
    filterState.duration = '';
    filterState.channels.clear();
  }

  function renderChannelPicker() {
    const listEl = panelEl.querySelector('#plc-channel-list');
    if (!listEl) return;
    const searchQ = panelEl.querySelector('#plc-channel-search').value.trim().toLowerCase();

    const counts = {};
    videos.forEach(v => { if (v.channel) counts[v.channel] = (counts[v.channel] || 0) + 1; });

    const rows = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .filter(([c]) => !searchQ || c.toLowerCase().includes(searchQ));

    if (rows.length === 0) {
      listEl.innerHTML = '<div class="plc-empty-small">No channels match.</div>';
      return;
    }

    const frag = document.createDocumentFragment();
    rows.forEach(([ch, n]) => {
      const label = document.createElement('label');
      label.className = 'plc-channel-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = filterState.channels.has(ch);
      cb.addEventListener('change', () => {
        if (cb.checked) filterState.channels.add(ch);
        else filterState.channels.delete(ch);
        updateChannelButtonLabel();
        renderVideoList();
      });
      const txt = document.createElement('span');
      txt.textContent = `${ch} (${n})`;
      label.append(cb, txt);
      frag.appendChild(label);
    });
    listEl.innerHTML = '';
    listEl.appendChild(frag);
  }

  function updateChannelButtonLabel() {
    const btn = panelEl?.querySelector('#plc-f-channels-btn');
    if (!btn) return;
    const n = filterState.channels.size;
    btn.textContent = n === 0 ? 'Any channel ▾' : `${n} channel${n !== 1 ? 's' : ''} ▾`;
  }

  function clearFilters() {
    resetFilterState();
    panelEl.querySelector('#plc-f-keyword').value = '';
    panelEl.querySelector('#plc-f-year-from').value = '';
    panelEl.querySelector('#plc-f-year-to').value = '';
    panelEl.querySelector('#plc-f-duration').value = '';
    panelEl.querySelector('#plc-channel-picker').hidden = true;
    updateChannelButtonLabel();
    renderVideoList();
  }

  // ─── Load all videos ─────────────────────────────────────────────────────

  async function loadAllVideos() {
    const btn     = panelEl?.querySelector('#plc-load-all');
    const totalEl = panelEl?.querySelector('#plc-total-count');

    if (btn) { btn.disabled = true; btn.textContent = '↓ Loading…'; }

    let lastCount = 0, stable = 0;
    while (stable < 3) {
      // YouTube's IntersectionObserver fires when ytd-continuation-item-renderer
      // enters the viewport — that is what actually triggers the next batch fetch.
      // window.scrollTo(0, body.scrollHeight) does nothing because YouTube sets
      // body { overflow: hidden } and the real scroll root is <html>.
      const cont = document.querySelector('ytd-continuation-item-renderer');
      if (cont) {
        cont.scrollIntoView({ behavior: 'instant', block: 'center' });
      } else {
        // No continuation element: either all loaded, or initial render not done.
        // Fall back to scrolling the real scroll root.
        const h = document.documentElement.scrollHeight;
        document.documentElement.scrollTop = h;
      }

      await sleep(1500);

      const count = document.querySelectorAll('ytd-playlist-video-renderer').length;
      if (totalEl) totalEl.textContent = `${count} loaded…`;
      stable = count === lastCount ? stable + 1 : 0;
      lastCount = count;
    }

    // Scroll back using the real scroll root
    document.documentElement.scrollTop = 0;

    videos = scrapeVideos();
    renderVideoList();
    updateChannelButtonLabel();
    const picker = panelEl?.querySelector('#plc-channel-picker');
    if (picker && !picker.hidden) renderChannelPicker();

    if (btn) { btn.disabled = false; btn.textContent = '↓ Refresh'; }
    showNotice(`${videos.length} videos loaded — combine filters (Title + Year + Channels), then click "Select visible".`, 'info');
  }

  // ─── Video removal ───────────────────────────────────────────────────────

  async function removeVideo(video) {
    const el = video.el;
    if (!document.body.contains(el)) return { ok: true };

    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(300);

    const menuRenderer = el.querySelector('ytd-menu-renderer');
    if (!menuRenderer) return { ok: false, reason: 'no-menu-renderer' };
    const menuBtn = menuRenderer.querySelector(
      'yt-icon-button#button button, button.yt-icon-button, yt-icon-button button'
    );
    if (!menuBtn) return { ok: false, reason: 'no-menu-btn' };

    menuBtn.click();
    await sleep(500);

    const popup = document.querySelector(
      'tp-yt-iron-dropdown:not([aria-hidden="true"]) ytd-menu-popup-renderer,' +
      'ytd-popup-container ytd-menu-popup-renderer'
    );
    if (!popup) { pressEscape(); return { ok: false, reason: 'no-popup' }; }

    let removeItem = null;
    for (const item of popup.querySelectorAll('ytd-menu-service-item-renderer, tp-yt-paper-item')) {
      if (item.textContent.trim().toLowerCase().startsWith('remove from')) {
        removeItem = item; break;
      }
    }
    if (!removeItem) { pressEscape(); return { ok: false, reason: 'no-remove-option' }; }

    removeItem.click();
    await sleep(350);
    return { ok: true };
  }

  // ─── Panel HTML ──────────────────────────────────────────────────────────

  function buildPanelHTML(playlistName) {
    return `
      <div id="plc-header">
        <div id="plc-title">
          <svg id="plc-logo" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="2" y="4" width="16" height="2" rx="1" fill="#ff4444"/>
            <rect x="2" y="9" width="12" height="2" rx="1" fill="currentColor"/>
            <rect x="2" y="14" width="9" height="2" rx="1" fill="currentColor"/>
          </svg>
          <div id="plc-header-text">
            <span id="plc-app-name">Playlist Cleaner</span>
            <span id="plc-playlist-name" title="${escapeAttr(playlistName)}">${escapeHTML(playlistName)}</span>
          </div>
        </div>
        <button id="plc-close" title="Close" aria-label="Close">✕</button>
      </div>

      <div id="plc-playlist-row">
        <span class="plc-section-label">SWITCH PLAYLIST</span>
        <select id="plc-playlist-select" title="Navigate to another playlist">
          <option value="" disabled selected>Loading your playlists…</option>
        </select>
      </div>

      <div id="plc-filters">
        <div class="plc-section-label">FILTERS — combine to narrow the list</div>

        <div class="plc-filter-row">
          <label class="plc-inline-label" for="plc-f-keyword">Title:</label>
          <input id="plc-f-keyword" type="text" placeholder="contains…" />
        </div>

        <div class="plc-filter-row">
          <label class="plc-inline-label">Year added:</label>
          <input id="plc-f-year-from" type="number" min="2005" max="2099" placeholder="from" class="plc-year-input" />
          <span class="plc-hint">—</span>
          <input id="plc-f-year-to"   type="number" min="2005" max="2099" placeholder="to"   class="plc-year-input" />
        </div>

        <div class="plc-filter-row">
          <label class="plc-inline-label" for="plc-f-duration">Duration:</label>
          <select id="plc-f-duration">
            <option value="">any</option>
            <option value="short">Shorts (≤60s)</option>
            <option value="clip">Clips (1–5 min)</option>
            <option value="medium">Medium (5–20 min)</option>
            <option value="long">Long (&gt;20 min)</option>
          </select>
        </div>

        <div class="plc-filter-row">
          <label class="plc-inline-label">Channels:</label>
          <button class="plc-chip" id="plc-f-channels-btn">Any channel ▾</button>
          <button class="plc-chip" id="plc-clear-filters">Clear filters</button>
        </div>

        <div id="plc-channel-picker" hidden>
          <input id="plc-channel-search" type="text" placeholder="Search channels…" />
          <div id="plc-channel-list"></div>
        </div>
      </div>

      <div id="plc-stats-bar">
        <span id="plc-selected-count">None selected</span>
        <span id="plc-total-count">Loading…</span>
        <button class="plc-chip" id="plc-sel-visible" title="Select every video currently matching the filters">Select visible</button>
        <button class="plc-chip" id="plc-deselect-all" title="Clear all selections">Clear</button>
        <button id="plc-load-all" title="Scroll to force YouTube to render all videos, then refresh the list">↓ Refresh</button>
      </div>

      <div id="plc-video-list" role="list"></div>

      <div id="plc-footer">
        <button id="plc-remove-btn" disabled>
          🗑 Remove Selected (<span id="plc-remove-count">0</span>)
        </button>
        <div id="plc-progress" hidden>
          <div id="plc-progress-track"><div id="plc-progress-fill"></div></div>
          <span id="plc-progress-text">Working…</span>
        </div>
        <div id="plc-notice" hidden></div>
      </div>
    `;
  }

  // ─── Panel creation ──────────────────────────────────────────────────────

  function createPanel() {
    const panel = document.createElement('div');
    panel.id = 'plc-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Playlist Cleaner');
    panel.innerHTML = buildPanelHTML(getPlaylistName());
    document.body.appendChild(panel);

    panel.querySelector('#plc-close').addEventListener('click', () => panel.remove());

    // Playlist switcher — navigate immediately on change
    panel.querySelector('#plc-playlist-select').addEventListener('change', function () {
      if (this.value) window.location.href = this.value;
    });

    const kwEl = panel.querySelector('#plc-f-keyword');
    kwEl.addEventListener('input', () => {
      filterState.keyword = kwEl.value.trim().toLowerCase();
      renderVideoList();
    });

    const bindYearInput = (id, key) => {
      const el = panel.querySelector(id);
      el.addEventListener('input', () => {
        const n = parseInt(el.value, 10);
        filterState[key] = isNaN(n) ? null : n;
        renderVideoList();
      });
    };
    bindYearInput('#plc-f-year-from', 'yearFrom');
    bindYearInput('#plc-f-year-to',   'yearTo');

    const durEl = panel.querySelector('#plc-f-duration');
    durEl.addEventListener('change', () => {
      filterState.duration = durEl.value;
      renderVideoList();
    });

    const chBtn    = panel.querySelector('#plc-f-channels-btn');
    const chPicker = panel.querySelector('#plc-channel-picker');
    chBtn.addEventListener('click', () => {
      chPicker.hidden = !chPicker.hidden;
      if (!chPicker.hidden) renderChannelPicker();
    });
    panel.querySelector('#plc-channel-search').addEventListener('input', renderChannelPicker);

    panel.querySelector('#plc-clear-filters').addEventListener('click', clearFilters);

    panel.querySelector('#plc-sel-visible').addEventListener('click', () => {
      const vis = visibleVideos();
      vis.forEach(v => v.selected = true);
      renderVideoList();
      showNotice(`${vis.length} visible video${vis.length !== 1 ? 's' : ''} selected.`, 'info');
    });
    panel.querySelector('#plc-deselect-all').addEventListener('click', () => {
      videos.forEach(v => v.selected = false);
      renderVideoList();
    });

    panel.querySelector('#plc-load-all').addEventListener('click',   loadAllVideos);
    panel.querySelector('#plc-remove-btn').addEventListener('click', startRemoval);

    makeDraggable(panel, panel.querySelector('#plc-header'));
    return panel;
  }

  function getPlaylistName() {
    return textFrom(document,
      'ytd-playlist-header-renderer h1 yt-formatted-string',
      'ytd-playlist-header-renderer #title yt-formatted-string',
      'ytd-playlist-header-renderer #title'
    ) || 'Playlist';
  }

  async function populatePlaylistSwitcher() {
    const select = panelEl.querySelector('#plc-playlist-select');
    const playlists = await fetchPlaylistsFromLibrary();

    select.innerHTML = '<option value="" disabled selected>📋 Switch playlist…</option>';

    if (playlists.length === 0) {
      const o = document.createElement('option');
      o.disabled = true; o.textContent = 'No playlists found (are you logged in?)';
      select.appendChild(o);
      return;
    }

    const currentListId = new URLSearchParams(window.location.search).get('list') || '';
    playlists.forEach(p => {
      const o = document.createElement('option');
      o.value = p.url;
      const isHere = currentListId && p.url.includes(currentListId);
      o.textContent = (isHere ? '✓ ' : '') + (p.name.length > 42 ? p.name.slice(0, 40) + '…' : p.name);
      if (isHere) o.selected = true;
      select.appendChild(o);
    });
  }

  function makeDraggable(panel, handle) {
    let sx, sy, ox = 0, oy = 0;
    handle.style.cursor = 'grab';

    handle.addEventListener('mousedown', e => {
      if (e.target.id === 'plc-close') return;
      e.preventDefault();
      sx = e.clientX - ox;
      sy = e.clientY - oy;
      handle.style.cursor = 'grabbing';

      const onMove = e => {
        ox = e.clientX - sx;
        oy = e.clientY - sy;
        panel.style.transform = `translate(${ox}px,${oy}px)`;
      };
      const onUp = () => {
        handle.style.cursor = 'grab';
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };

      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  }

  // ─── Video list rendering ────────────────────────────────────────────────

  function buildVideoRowHTML(v, i) {
    const isShort = v.durationSecs !== null && v.durationSecs <= 60;
    return `
      <input type="checkbox" class="plc-check" id="plc-v-${i}"
             ${v.selected ? 'checked' : ''} aria-label="${escapeAttr(v.title)}" />
      <label class="plc-video-body" for="plc-v-${i}">
        <span class="plc-video-title">${escapeHTML(v.title)}</span>
        <span class="plc-video-meta">
          ${isShort ? '<span class="plc-badge plc-badge-short">Short</span>' : ''}
          <span class="plc-dur">${escapeHTML(v.durationText)}</span>
          ${v.channel  ? `<span class="plc-channel">${escapeHTML(v.channel)}</span>` : ''}
          ${v.yearAdded ? `<span class="plc-year">${v.yearAdded}</span>` : ''}
        </span>
      </label>
    `;
  }

  function renderVideoList() {
    const list = panelEl.querySelector('#plc-video-list');
    const totalEl = panelEl.querySelector('#plc-total-count');

    if (videos.length === 0) {
      list.innerHTML = '<div class="plc-empty">No videos found.</div>';
      if (totalEl) totalEl.textContent = '0 loaded';
      updateStats(); return;
    }

    const visible = visibleVideos();
    if (totalEl) {
      totalEl.textContent = visible.length === videos.length
        ? `${videos.length} loaded`
        : `${visible.length} of ${videos.length} match`;
    }

    if (visible.length === 0) {
      list.innerHTML = '<div class="plc-empty">No videos match the current filters.</div>';
      updateStats(); return;
    }

    const frag = document.createDocumentFragment();
    visible.forEach((v, i) => {
      const row = document.createElement('div');
      row.className = 'plc-video-row' + (v.selected ? ' plc-selected' : '');
      row.setAttribute('role', 'listitem');
      row.innerHTML = buildVideoRowHTML(v, i);
      row.querySelector('.plc-check').addEventListener('change', e => {
        v.selected = e.target.checked;
        row.classList.toggle('plc-selected', e.target.checked);
        updateStats();
      });
      frag.appendChild(row);
    });
    list.innerHTML = '';
    list.appendChild(frag);
    updateStats();
  }

  function updateStats() {
    const sel = videos.filter(v => v.selected).length;
    panelEl.querySelector('#plc-selected-count').textContent = sel === 0 ? 'None selected' : `${sel} selected`;
    panelEl.querySelector('#plc-remove-count').textContent   = sel;
    panelEl.querySelector('#plc-remove-btn').disabled        = sel === 0 || removing;
  }

  function showNotice(msg, type = 'info') {
    if (!panelEl) return;
    const el = panelEl.querySelector('#plc-notice');
    el.textContent = msg;
    el.className = 'plc-notice plc-notice-' + type;
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => (el.hidden = true), 6000);
  }

  // ─── Bulk removal ────────────────────────────────────────────────────────

  async function startRemoval() {
    const toRemove = videos.filter(v => v.selected);
    if (!toRemove.length || removing) return;
    if (!confirm(`Remove ${toRemove.length} video${toRemove.length !== 1 ? 's' : ''} from this playlist?\n\nThis cannot be undone.`)) return;

    removing = true;
    const btn          = panelEl.querySelector('#plc-remove-btn');
    const progress     = panelEl.querySelector('#plc-progress');
    const fill         = panelEl.querySelector('#plc-progress-fill');
    const progressText = panelEl.querySelector('#plc-progress-text');

    btn.disabled = true;
    progress.hidden = false;
    panelEl.querySelector('#plc-notice').hidden = true;

    let done = 0, failed = 0;
    for (let i = 0; i < toRemove.length; i++) {
      const v = toRemove[i];
      fill.style.width = Math.round((i / toRemove.length) * 100) + '%';
      progressText.textContent = `Removing ${i + 1} / ${toRemove.length}: ${v.title.slice(0, 38)}…`;

      const result = await removeVideo(v);
      if (result.ok) {
        done++;
        const idx = videos.indexOf(v);
        if (idx !== -1) videos.splice(idx, 1);
        await sleep(jitter(350));
      } else {
        failed++;
        await sleep(jitter(500));
      }
    }

    fill.style.width = '100%';
    progressText.textContent = `Done — removed ${done}${failed ? `, ${failed} failed` : ''}.`;
    await sleep(2500);
    progress.hidden = true;
    removing = false;

    videos.forEach((v, i) => (v.index = i));
    renderVideoList();
    const picker = panelEl.querySelector('#plc-channel-picker');
    if (picker && !picker.hidden) renderChannelPicker();
    if (failed > 0) showNotice(`${failed} removal${failed !== 1 ? 's' : ''} failed — "Remove from playlist" was not found. Try refreshing.`, 'warn');
  }

  // ─── Lightweight playlist picker (non-playlist pages) ────────────────────

  function togglePicker() {
    const existing = document.getElementById('plc-picker');
    if (existing) { existing.remove(); return; }

    const picker = document.createElement('div');
    picker.id = 'plc-picker';
    picker.innerHTML = `
      <div id="plc-picker-header">
        <span id="plc-picker-title">📋 Playlist Cleaner</span>
        <button id="plc-picker-close" aria-label="Close">✕</button>
      </div>
      <div id="plc-picker-subtitle">Select a playlist to start cleaning</div>
      <input id="plc-picker-search" type="text" placeholder="Search playlists…" autocomplete="off" />
      <div id="plc-picker-list"><div class="plc-picker-loading">Loading your playlists…</div></div>
    `;
    document.body.appendChild(picker);

    picker.querySelector('#plc-picker-close').addEventListener('click', () => picker.remove());

    const listEl  = picker.querySelector('#plc-picker-list');
    const searchEl = picker.querySelector('#plc-picker-search');

    fetchPlaylistsFromLibrary().then(playlists => {
      if (playlists.length === 0) {
        listEl.innerHTML = '<div class="plc-picker-empty">No playlists found.<br>Make sure you\'re logged in to YouTube.</div>';
        return;
      }

      function render(q = '') {
        const filtered = q
          ? playlists.filter(p => p.name.toLowerCase().includes(q.toLowerCase()))
          : playlists;
        listEl.innerHTML = '';
        if (filtered.length === 0) {
          listEl.innerHTML = '<div class="plc-picker-empty">No playlists match.</div>';
          return;
        }
        filtered.forEach(p => {
          const a = document.createElement('a');
          a.className = 'plc-picker-item';
          a.href = p.url;
          a.textContent = p.name;
          listEl.appendChild(a);
        });
      }

      render();
      searchEl.addEventListener('input', () => render(searchEl.value));
    });
  }

  // ─── Init ────────────────────────────────────────────────────────────────

  function init() {
    if (!userOwnsPlaylist()) return;

    const existing = document.getElementById('plc-panel');
    if (existing) existing.remove();

    resetFilterState();
    videos = scrapeVideos();
    panelEl = createPanel();
    renderVideoList();
    updateChannelButtonLabel();

    // These two run in the background — panel is already interactive
    populatePlaylistSwitcher();
    loadAllVideos();
  }

  return { init, togglePicker };
})();
