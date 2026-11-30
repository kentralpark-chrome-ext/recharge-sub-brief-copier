export const MESSAGE_ACTIONS = {
  GET_USER_STATUS: 'GET_USER_STATUS',
  TRIGGER_PAYMENT: 'TRIGGER_PAYMENT',
  EXECUTE_CORE_LOGIC: 'EXECUTE_CORE_LOGIC'
};

export function sendMessage(action, payload = {}) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ action, payload }, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(response || { ok: false, error: 'Empty response' });
      });
    } catch (err) {
      resolve({ ok: false, error: String(err) });
    }
  });
}
