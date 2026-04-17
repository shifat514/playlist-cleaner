/**
 * content.js — Entry point for Playlist Cleaner.
 * Runs on all YouTube pages (manifest v1.2).
 * - Playlist pages  → full Playlist Cleaner panel (auto-loads on navigation)
 * - Any other page  → lightweight Playlist Picker on toolbar click
 */
(function () {
  'use strict';

  let initialized = false;

  function isPlaylistPage() {
    return /youtube\.com\/playlist\?/.test(window.location.href);
  }

  function removeExistingPanel() {
    const p = document.getElementById('plc-panel');
    if (p) p.remove();
    initialized = false;
  }

  function waitForElement(selector, timeout = 10000) {
    return new Promise((resolve, reject) => {
      const el = document.querySelector(selector);
      if (el) return resolve(el);
      const obs = new MutationObserver(() => {
        const found = document.querySelector(selector);
        if (found) { obs.disconnect(); resolve(found); }
      });
      obs.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => { obs.disconnect(); reject(); }, timeout);
    });
  }

  async function tryInit() {
    if (!isPlaylistPage() || initialized) return;
    try {
      await waitForElement('ytd-playlist-video-list-renderer');
      await new Promise(r => setTimeout(r, 900));
      if (!isPlaylistPage()) return;
      initialized = true;
      window.PlaylistCleaner.init();
    } catch (_) {}
  }

  // Toolbar icon click → background.js sends PLC_TOGGLE
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type !== 'PLC_TOGGLE') return;

    if (isPlaylistPage()) {
      // Full panel toggle on playlist pages
      const panel = document.getElementById('plc-panel');
      if (panel) { panel.remove(); initialized = false; }
      else { initialized = false; tryInit(); }
    } else {
      // Lightweight picker on all other YouTube pages
      window.PlaylistCleaner.togglePicker();
    }
  });

  document.addEventListener('yt-navigate-finish', () => {
    removeExistingPanel();
    const picker = document.getElementById('plc-picker');
    if (picker) picker.remove();
    tryInit();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tryInit);
  } else {
    tryInit();
  }
})();
