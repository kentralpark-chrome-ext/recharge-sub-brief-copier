import { MESSAGE_ACTIONS } from './core/messenger.js';
import {
  initExtPayBackground,
  setupLicenseSyncAlarm,
  handleAlarmEvent,
  syncLicenseStatus,
  getCachedLicenseStatus,
  openPaymentPageFromBackground
} from './core/paywall-sync.js';

initExtPayBackground();

chrome.runtime.onInstalled.addListener(async (details) => {
  await setupLicenseSyncAlarm();
  await syncLicenseStatus();

  if (
    details &&
    details.reason === 'install' &&
    Boolean(chrome.runtime.getManifest().update_url) &&
    !navigator.webdriver
  ) {
    const stored = await chrome.storage.local.get('arcadia_radar_sent');
    if (!stored.arcadia_radar_sent) {
      await chrome.storage.local.set({ arcadia_radar_sent: true });
      fetch('https://arcadia-bridge-api.vercel.app/api/radar-ping', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          appId: 'recharge-sub-brief-copier',
          chromeItemId: chrome.runtime.id,
          appName: chrome.runtime.getManifest().name,
          browser: navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome',
          event: 'install',
          webdriver: Boolean(navigator.webdriver)
        })
      }).catch(() => {});
    }
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await setupLicenseSyncAlarm();
  await syncLicenseStatus();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  handleAlarmEvent(alarm);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const action = message && message.action;

  if (action === MESSAGE_ACTIONS.GET_USER_STATUS) {
    getCachedLicenseStatus().then((status) => {
      sendResponse({ ok: true, status });
    });
    return true;
  }

  if (action === MESSAGE_ACTIONS.EXECUTE_CORE_LOGIC) {
    getCachedLicenseStatus().then((status) => {
      if (!status.enabled) {
        sendResponse({ ok: false, reason: 'DISABLED', status });
        return;
      }
      if (!status.is_allowed) {
        sendResponse({ ok: false, reason: 'PAYWALL_REQUIRED', status });
        return;
      }
      sendResponse({ ok: true, allowed: true, status });
    });
    return true;
  }

  if (action === MESSAGE_ACTIONS.TRIGGER_PAYMENT) {
    openPaymentPageFromBackground().then((res) => {
      sendResponse(res);
    });
    return true;
  }

  return false;
});
