import ExtPay from 'extpay';
import { APP_CONFIG } from '../app/config.js';
import { STORAGE_KEYS, getStorage, setStorage, ensureInstallTimestamp } from './storage.js';

const ALARM_NAME = 'extpay_daily_license_sync';
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const extpay = ExtPay(APP_CONFIG.EXTPAY_ID);

export function initExtPayBackground() {
  extpay.startBackground();
}

export async function setupLicenseSyncAlarm() {
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (!existing) {
    chrome.alarms.create(ALARM_NAME, {
      delayInMinutes: 1,
      periodInMinutes: 1440
    });
  }
}

export async function handleAlarmEvent(alarm) {
  if (alarm && alarm.name === ALARM_NAME) {
    await syncLicenseStatus();
  }
}

function evaluateTrialState(installTs) {
  const elapsedMs = Math.max(0, Date.now() - installTs);
  const trialTotalMs = APP_CONFIG.TRIAL_DAYS * DAY_MS;
  const remainingMs = Math.max(0, trialTotalMs - elapsedMs);
  const trialDaysLeft = Math.ceil(remainingMs / DAY_MS);
  const isTrialActive = remainingMs > 0;
  return {
    isTrialActive,
    trialDaysLeft,
    trialEndsAt: installTs + trialTotalMs
  };
}

export async function syncLicenseStatus() {
  const installTs = await ensureInstallTimestamp();
  const trialInfo = evaluateTrialState(installTs);
  const existingData = await getStorage([STORAGE_KEYS.LICENSE_CACHE]);
  const prevCache = existingData[STORAGE_KEYS.LICENSE_CACHE] || null;

  try {
    const user = await extpay.getUser();
    const paid = Boolean(user && user.paid);
    const isAllowed = paid || trialInfo.isTrialActive;

    const nextCache = {
      is_allowed: isAllowed,
      paid,
      is_trial: !paid && trialInfo.isTrialActive,
      trial_days_left: trialInfo.trialDaysLeft,
      expire_at: paid ? null : trialInfo.trialEndsAt,
      synced_at: Date.now(),
      offline_fallback: false
    };

    await setStorage({ [STORAGE_KEYS.LICENSE_CACHE]: nextCache });
    return nextCache;
  } catch (_err) {
    if (prevCache && prevCache.synced_at && (Date.now() - prevCache.synced_at) <= FORTY_EIGHT_HOURS_MS) {
      const stillAllowed = prevCache.paid || trialInfo.isTrialActive;
      const fallbackCache = {
        ...prevCache,
        is_allowed: stillAllowed,
        is_trial: !prevCache.paid && trialInfo.isTrialActive,
        trial_days_left: trialInfo.trialDaysLeft,
        offline_fallback: true
      };
      await setStorage({ [STORAGE_KEYS.LICENSE_CACHE]: fallbackCache });
      return fallbackCache;
    }

    const localOnlyCache = {
      is_allowed: trialInfo.isTrialActive,
      paid: false,
      is_trial: trialInfo.isTrialActive,
      trial_days_left: trialInfo.trialDaysLeft,
      expire_at: trialInfo.trialEndsAt,
      synced_at: 0,
      offline_fallback: true
    };
    await setStorage({ [STORAGE_KEYS.LICENSE_CACHE]: localOnlyCache });
    return localOnlyCache;
  }
}

export async function getCachedLicenseStatus() {
  const installTs = await ensureInstallTimestamp();
  const trialInfo = evaluateTrialState(installTs);
  const data = await getStorage([STORAGE_KEYS.LICENSE_CACHE, STORAGE_KEYS.EXTENSION_ENABLED]);
  const cache = data[STORAGE_KEYS.LICENSE_CACHE];
  const enabled = data[STORAGE_KEYS.EXTENSION_ENABLED] !== false;

  if (!cache) {
    const fresh = await syncLicenseStatus();
    return { ...fresh, enabled };
  }

  const isAllowed = Boolean(cache.paid) || trialInfo.isTrialActive;
  return {
    ...cache,
    is_allowed: isAllowed,
    is_trial: !cache.paid && trialInfo.isTrialActive,
    trial_days_left: trialInfo.trialDaysLeft,
    enabled
  };
}

export async function openPaymentPageFromBackground() {
  try {
    await extpay.openPaymentPage();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
