/**
 * background.js — Service worker for Playlist Cleaner.
 * Listens for toolbar icon clicks and tells the content script to toggle the panel.
 */
chrome.action.onClicked.addListener((tab) => {
  if (!tab.id || !/youtube\.com\/playlist\?/.test(tab.url || '')) return;

  chrome.tabs.sendMessage(tab.id, { type: 'PLC_TOGGLE' }, () => {
    // Suppress "no receiving end" error when content script isn't ready yet
    void chrome.runtime.lastError;
  });
});
