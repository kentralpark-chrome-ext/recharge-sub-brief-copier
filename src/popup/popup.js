import ExtPay from 'extpay';
import { APP_CONFIG } from '../app/config.js';
import { MESSAGE_ACTIONS, sendMessage } from '../core/messenger.js';
import { STORAGE_KEYS, setStorage } from '../core/storage.js';

const extpay = ExtPay(APP_CONFIG.EXTPAY_ID);

function updateToggleVisual(btn, knob, descEl, isEnabled) {
  btn.setAttribute('aria-checked', isEnabled ? 'true' : 'false');
  if (isEnabled) {
    btn.classList.remove('bg-slate-300');
    btn.classList.add('bg-blue-600');
    knob.classList.remove('translate-x-0');
    knob.classList.add('translate-x-5');
    descEl.textContent = 'Toolbar visible on Recharge';
  } else {
    btn.classList.remove('bg-blue-600');
    btn.classList.add('bg-slate-300');
    knob.classList.remove('translate-x-5');
    knob.classList.add('translate-x-0');
    descEl.textContent = 'Toolbar hidden on page';
  }
}

function notifyActiveTabsToggle(isEnabled) {
  try {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (chrome.runtime.lastError || !tabs) return;
      for (const tab of tabs) {
        if (tab && typeof tab.id === 'number') {
          chrome.tabs.sendMessage(tab.id, {
            action: 'TOGGLE_ON_PAGE_CONTROLS',
            enabled: isEnabled
          }, () => {
            void chrome.runtime.lastError;
          });
        }
      }
    });
  } catch (_err) {
  }
}

function renderLicenseState(status, badgeEl, detailEl, upgradeBtn) {
  if (!status) {
    badgeEl.textContent = 'Trial Active';
    badgeEl.className = 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800';
    detailEl.textContent = '7-day full-access free trial active.';
    return;
  }

  if (status.paid) {
    badgeEl.textContent = 'Pro Active';
    badgeEl.className = 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
    detailEl.textContent = 'Unlimited multi-page TSV & CSV exports unlocked.';
    upgradeBtn.textContent = 'Manage Subscription';
    upgradeBtn.className = 'w-full py-2 px-3 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-md transition-colors shadow-sm';
    return;
  }

  if (status.is_trial) {
    const days = status.trial_days_left ?? 7;
    badgeEl.textContent = `Trial: ${days}d left`;
    badgeEl.className = 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800';
    detailEl.textContent = `Full features unlocked during your ${APP_CONFIG.TRIAL_DAYS}-day reverse trial.`;
    upgradeBtn.textContent = `Upgrade Early (${APP_CONFIG.MONTHLY_PRICE_USD})`;
    return;
  }

  badgeEl.textContent = 'Trial Expired';
  badgeEl.className = 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800';
  detailEl.textContent = `Your ${APP_CONFIG.TRIAL_DAYS}-day trial has ended. Upgrade to resume bulk exports.`;
  upgradeBtn.textContent = `Unlock Pro (${APP_CONFIG.MONTHLY_PRICE_USD})`;
}

document.addEventListener('DOMContentLoaded', async () => {
  const toggleBtn = document.getElementById('enable-toggle-btn');
  const toggleKnob = document.getElementById('enable-toggle-knob');
  const toggleDesc = document.getElementById('toggle-desc');
  const badgeEl = document.getElementById('license-badge');
  const detailEl = document.getElementById('license-detail');
  const upgradeBtn = document.getElementById('upgrade-btn');
  const privacyLink = document.getElementById('privacy-link');

  if (privacyLink && APP_CONFIG.PRIVACY_POLICY_URL) {
    privacyLink.href = APP_CONFIG.PRIVACY_POLICY_URL;
  }

  let currentEnabled = true;
  const res = await sendMessage(MESSAGE_ACTIONS.GET_USER_STATUS);
  const status = res && res.ok ? res.status : null;

  if (status) {
    currentEnabled = status.enabled !== false;
  }
  updateToggleVisual(toggleBtn, toggleKnob, toggleDesc, currentEnabled);
  renderLicenseState(status, badgeEl, detailEl, upgradeBtn);

  toggleBtn.addEventListener('click', async () => {
    currentEnabled = !currentEnabled;
    updateToggleVisual(toggleBtn, toggleKnob, toggleDesc, currentEnabled);
    await setStorage({ [STORAGE_KEYS.EXTENSION_ENABLED]: currentEnabled });
    notifyActiveTabsToggle(currentEnabled);
  });

  upgradeBtn.addEventListener('click', () => {
    try {
      extpay.openPaymentPage();
    } catch (_err) {
      sendMessage(MESSAGE_ACTIONS.TRIGGER_PAYMENT);
    }
  });
});
