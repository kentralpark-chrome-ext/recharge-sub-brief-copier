export const STORAGE_KEYS = {
  LICENSE_CACHE: 'ext_license_cache_v1',
  INSTALL_TIMESTAMP: 'ext_install_timestamp_v1',
  EXTENSION_ENABLED: 'ext_enabled_v1'
};

export async function getStorage(keys) {
  return new Promise((resolve) => {
    chrome.storage.local.get(keys, (result) => {
      resolve(result || {});
    });
  });
}

export async function setStorage(items) {
  return new Promise((resolve) => {
    chrome.storage.local.set(items, () => {
      resolve();
    });
  });
}

export async function ensureInstallTimestamp() {
  const data = await getStorage([STORAGE_KEYS.INSTALL_TIMESTAMP, STORAGE_KEYS.EXTENSION_ENABLED]);
  const updates = {};
  let installTs = data[STORAGE_KEYS.INSTALL_TIMESTAMP];
  if (!installTs) {
    installTs = Date.now();
    updates[STORAGE_KEYS.INSTALL_TIMESTAMP] = installTs;
  }
  if (typeof data[STORAGE_KEYS.EXTENSION_ENABLED] === 'undefined') {
    updates[STORAGE_KEYS.EXTENSION_ENABLED] = true;
  }
  if (Object.keys(updates).length > 0) {
    await setStorage(updates);
  }
  return installTs;
}
