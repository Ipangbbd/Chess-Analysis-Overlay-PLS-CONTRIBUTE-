/**
 * Minimal MV3 service worker to open the extension Dashboard tab on request.
 */
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.type === 'OPEN_DASHBOARD') {
    const url = chrome.runtime.getURL('dashboard/dashboard.html');
    chrome.tabs.create({ url }, () => {
      sendResponse({ ok: true });
    });
    return true;
  }
  return false;
});
