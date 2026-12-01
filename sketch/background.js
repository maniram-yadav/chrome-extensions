importScripts('draw.js');
const { DEFAULTS } = globalThis.SketchDraw;

async function getSettings() {
  return chrome.storage.sync.get(DEFAULTS);
}

async function updateBadge() {
  const { enabled, color } = await getSettings();
  await chrome.action.setBadgeText({ text: enabled ? 'ON' : '' });
  await chrome.action.setBadgeBackgroundColor({ color: enabled ? color : '#9aa0a6' });
  await chrome.action.setTitle({
    title: enabled ? 'Sketch: ON (hold right mouse button to draw)' : 'Sketch: OFF'
  });
}

// Tabs that were open before install don't have the content script yet.
async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*', 'file:///*'] });
  await Promise.all(tabs.map(tab =>
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['draw.js', 'content.js']
    }).catch(() => {}) // restricted pages (Web Store, etc.)
  ));
}

async function clearActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) chrome.tabs.sendMessage(tab.id, { type: 'sketch:clear' }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(async () => {
  // Fill in any settings that are missing, keep the ones already saved.
  await chrome.storage.sync.set(await getSettings());
  await updateBadge();
  await injectIntoOpenTabs();
});

chrome.runtime.onStartup.addListener(updateBadge);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && ('enabled' in changes || 'color' in changes)) updateBadge();
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'toggle-drawing') {
    const { enabled } = await getSettings();
    await chrome.storage.sync.set({ enabled: !enabled });
  } else if (command === 'clear-drawings') {
    await clearActiveTab();
  }
});
