import { MESSAGE_ACTIONS, sendMessage } from '../core/messenger.js';
import { STORAGE_KEYS } from '../core/storage.js';

const TOOLBAR_ATTR = 'data-recharge-subs-exporter-injected';
const COMMON_INJECTED_ATTR = 'data-kentalpark-injected';
const TOOLBAR_ID = 'recharge-subs-bulk-exporter-bar';
const MAX_PAGES = 50;
const PAGE_WAIT_TIMEOUT_MS = 8000;
const PAGE_SETTLE_DELAY_MS = 450;

let isCollecting = false;
let cancelRequested = false;
let observerInstance = null;
let reinjectTimer = null;
let controlsVisible = true;

function isTargetListView() {
  const path = (window.location.pathname || '').toLowerCase();
  const search = (window.location.search || '').toLowerCase();
  if (
    path.includes('subscription') ||
    path.includes('order') ||
    path.includes('upcoming') ||
    path.includes('customer') ||
    search.includes('subscription') ||
    search.includes('upcoming')
  ) {
    return true;
  }
  const headingText = Array.from(document.querySelectorAll('h1, h2, [role="heading"]'))
    .map((el) => (el.textContent || '').trim().toLowerCase())
    .join(' ');
  return (
    headingText.includes('subscription') ||
    headingText.includes('upcoming') ||
    headingText.includes('scheduled order')
  );
}

function findPrimaryDataContainer() {
  const tables = Array.from(document.querySelectorAll('table'));
  let bestContainer = null;
  let maxScore = 0;

  for (const table of tables) {
    if (!table.offsetParent && table.getClientRects().length === 0) continue;
    const rows = table.querySelectorAll('tbody tr, tr');
    const headers = table.querySelectorAll('thead th, th');
    if (rows.length < 1 || headers.length < 3) continue;

    const headerText = Array.from(headers)
      .map((h) => (h.textContent || '').trim().toLowerCase())
      .join(' ');

    let score = rows.length + headers.length * 2;
    if (headerText.includes('status')) score += 15;
    if (headerText.includes('customer') || headerText.includes('email')) score += 15;
    if (headerText.includes('subscription') || headerText.includes('product')) score += 15;
    if (headerText.includes('charge') || headerText.includes('next') || headerText.includes('price')) score += 10;

    if (score > maxScore) {
      maxScore = score;
      bestContainer = { type: 'table', element: table };
    }
  }

  if (bestContainer) return bestContainer;

  const divGrids = Array.from(document.querySelectorAll('[role="table"], [data-rse-div-table="true"], .rse-react-grid'));
  for (const grid of divGrids) {
    if (!grid.offsetParent && grid.getClientRects().length === 0) continue;
    const rows = grid.querySelectorAll('[role="row"], [data-rse-div-row="true"]');
    if (rows.length >= 2) {
      return { type: 'div-grid', element: grid };
    }
  }

  return null;
}

function injectStyles() {
  if (document.getElementById('recharge-subs-exporter-style')) return;
  const style = document.createElement('style');
  style.id = 'recharge-subs-exporter-style';
  style.textContent = `
    #${TOOLBAR_ID} {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 14px;
      margin: 0 0 12px 0;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      color: #0f172a;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      z-index: 20;
    }
    #${TOOLBAR_ID}[data-hidden="true"] {
      display: none !important;
    }
    #${TOOLBAR_ID} .rse-left,
    #${TOOLBAR_ID} .rse-right {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    #${TOOLBAR_ID} .rse-badge {
      font-weight: 700;
      font-size: 12px;
      color: #1e293b;
      background: #e2e8f0;
      padding: 3px 8px;
      border-radius: 5px;
      letter-spacing: 0.01em;
    }
    #${TOOLBAR_ID} .rse-select {
      height: 32px;
      padding: 0 10px;
      border: 1px solid #94a3b8;
      border-radius: 6px;
      background: #ffffff;
      color: #0f172a;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
    }
    #${TOOLBAR_ID} .rse-btn {
      height: 32px;
      padding: 0 12px;
      border-radius: 6px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid transparent;
      transition: background-color 0.15s ease, opacity 0.15s ease;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    #${TOOLBAR_ID} .rse-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    #${TOOLBAR_ID} .rse-btn-primary {
      background: #0f172a;
      color: #ffffff;
    }
    #${TOOLBAR_ID} .rse-btn-primary:hover:not(:disabled) {
      background: #1e293b;
    }
    #${TOOLBAR_ID} .rse-btn-secondary {
      background: #ffffff;
      color: #0f172a;
      border-color: #94a3b8;
    }
    #${TOOLBAR_ID} .rse-btn-secondary:hover:not(:disabled) {
      background: #f1f5f9;
    }
    #${TOOLBAR_ID} .rse-btn-cancel {
      background: #dc2626;
      color: #ffffff;
      display: none;
    }
    #${TOOLBAR_ID} .rse-btn-cancel:hover {
      background: #b91c1c;
    }
    #${TOOLBAR_ID} .rse-btn-upgrade {
      background: #4f46e5;
      color: #ffffff;
      display: none;
    }
    #${TOOLBAR_ID} .rse-status-msg {
      font-size: 12px;
      color: #334155;
      font-weight: 500;
    }
    #${TOOLBAR_ID} .rse-status-msg.rse-error {
      color: #b91c1c;
      font-weight: 600;
    }
    #${TOOLBAR_ID} .rse-status-msg.rse-success {
      color: #047857;
      font-weight: 600;
    }
  `;
  document.head.appendChild(style);
}

function cleanCellText(raw) {
  if (!raw) return '';
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function isMoneyColumn(headerLabel) {
  const h = headerLabel.toLowerCase();
  return (
    h.includes('price') ||
    h.includes('total') ||
    h.includes('amount') ||
    h.includes('revenue') ||
    h.includes('subtotal') ||
    h.includes('value') ||
    h.includes('cost')
  );
}

function normalizeMoneyValue(text) {
  const cleaned = cleanCellText(text);
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned.toLowerCase() === 'n/a') {
    return '0';
  }
  const numeric = cleaned.replace(/[$¥€£,\s]/g, '').replace(/[^\d.-]/g, '');
  if (!numeric || numeric === '-' || numeric === '.') {
    return '0';
  }
  const parsed = Number.parseFloat(numeric);
  if (Number.isNaN(parsed)) {
    return cleaned;
  }
  return parsed.toFixed(2);
}

function normalizeGeneralValue(text) {
  const cleaned = cleanCellText(text);
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned.toLowerCase() === 'n/a') {
    return '';
  }
  return cleaned;
}

function splitCustomerAndEmailIfCombined(cellElement, rawText) {
  const emailMatch = rawText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (!emailMatch) {
    return { customer: normalizeGeneralValue(rawText), email: '' };
  }
  const email = emailMatch[0].trim();
  const lines = (cellElement.innerText || rawText)
    .split(/\r?\n/)
    .map((line) => cleanCellText(line))
    .filter(Boolean);

  const nonEmailParts = lines.filter((line) => line.toLowerCase() !== email.toLowerCase());
  let customer = nonEmailParts.join(' ').replace(email, '').trim();
  if (!customer) {
    customer = cleanCellText(rawText.replace(email, ''));
  }
  return { customer, email };
}

function extractStructureFromContainer(container) {
  let rawHeaders = [];
  if (container.type === 'table') {
    const headerCells = Array.from(container.element.querySelectorAll('thead th'));
    rawHeaders =
      headerCells.length > 0
        ? headerCells
        : Array.from(container.element.querySelectorAll('tr:first-child th, tr:first-child td'));
  } else {
    const headerRow = container.element.querySelector('[role="row"]:first-child, [data-rse-div-header="true"]');
    rawHeaders = headerRow
      ? Array.from(headerRow.querySelectorAll('[role="columnheader"], [data-rse-div-cell="true"], :scope > div'))
      : [];
  }

  const columns = [];
  rawHeaders.forEach((th, index) => {
    const label = cleanCellText(th.innerText || th.textContent || '');
    const hasCheckbox = Boolean(th.querySelector('input[type="checkbox"]'));
    const isActionCol =
      label === '' ||
      label === '...' ||
      label === '•••' ||
      label.toLowerCase() === 'actions' ||
      label.toLowerCase() === 'action';

    if (hasCheckbox || isActionCol) {
      return;
    }
    columns.push({
      index,
      label: label || `Column_${index + 1}`,
      isMoney: isMoneyColumn(label),
      isCustomerCol: label.toLowerCase().includes('customer')
    });
  });

  const hasExplicitEmailCol = columns.some((c) => c.label.toLowerCase().includes('email'));
  const finalHeaders = [];
  columns.forEach((col) => {
    finalHeaders.push(col.label);
    if (col.isCustomerCol && !hasExplicitEmailCol) {
      finalHeaders.push('Email');
    }
  });

  return { columns, finalHeaders, hasExplicitEmailCol };
}

function matchesStatusFilter(rowTextLower, statusCellLower, filterMode) {
  if (filterMode === 'ALL') return true;
  const target = statusCellLower || rowTextLower;

  if (filterMode === 'CANCELLED') {
    return (
      target.includes('cancel') ||
      target.includes('churn') ||
      target.includes('expired') ||
      target.includes('inactive')
    );
  }
  if (filterMode === 'ACTIVE') {
    return target.includes('active') && !target.includes('inactive');
  }
  if (filterMode === 'UPCOMING') {
    return (
      target.includes('upcoming') ||
      target.includes('queued') ||
      target.includes('scheduled') ||
      target.includes('pending')
    );
  }
  return true;
}

function extractCurrentPageRows(container, structure, filterMode) {
  let targetRows = [];
  if (container.type === 'table') {
    const bodyRows = Array.from(container.element.querySelectorAll('tbody tr'));
    targetRows =
      bodyRows.length > 0
        ? bodyRows
        : Array.from(container.element.querySelectorAll('tr')).slice(1);
  } else {
    const allRows = Array.from(container.element.querySelectorAll('[role="row"], [data-rse-div-row="true"]'));
    targetRows = allRows.filter((r) => !r.hasAttribute('data-rse-div-header') && !r.querySelector('[role="columnheader"]'));
  }

  const statusCol = structure.columns.find((c) => c.label.toLowerCase().includes('status'));
  const extracted = [];

  for (const rowEl of targetRows) {
    const cells =
      container.type === 'table'
        ? Array.from(rowEl.querySelectorAll('td'))
        : Array.from(rowEl.querySelectorAll('[role="cell"], [data-rse-div-cell="true"], :scope > div'));

    if (cells.length === 0) continue;

    const rowFullText = cleanCellText(rowEl.innerText || rowEl.textContent || '');
    if (!rowFullText) continue;

    const statusRaw =
      statusCol && cells[statusCol.index]
        ? cleanCellText(cells[statusCol.index].innerText || cells[statusCol.index].textContent || '')
        : '';

    if (!matchesStatusFilter(rowFullText.toLowerCase(), statusRaw.toLowerCase(), filterMode)) {
      continue;
    }

    const rowValues = [];
    for (const col of structure.columns) {
      const cell = cells[col.index];
      if (!cell) {
        rowValues.push(col.isMoney ? '0' : '');
        if (col.isCustomerCol && !structure.hasExplicitEmailCol) {
          rowValues.push('');
        }
        continue;
      }

      const rawText = cell.innerText || cell.textContent || '';
      if (col.isCustomerCol && !structure.hasExplicitEmailCol) {
        const split = splitCustomerAndEmailIfCombined(cell, rawText);
        rowValues.push(split.customer);
        rowValues.push(split.email);
      } else if (col.isMoney) {
        rowValues.push(normalizeMoneyValue(rawText));
      } else {
        rowValues.push(normalizeGeneralValue(rawText));
      }
    }

    const dedupeKey = rowValues.slice(0, 4).join('|').toLowerCase();
    extracted.push({
      key: dedupeKey || rowFullText.toLowerCase(),
      values: rowValues
    });
  }

  return extracted;
}

function getContainerSignature(container) {
  if (!container || !container.element) return '';
  const selector = container.type === 'table' ? 'tbody tr, tr' : '[role="row"], [data-rse-div-row="true"]';
  const rows = Array.from(container.element.querySelectorAll(selector)).slice(0, 4);
  return rows.map((r) => cleanCellText(r.innerText || r.textContent || '')).join(' || ');
}

function isControlDisabled(el) {
  return (
    el.disabled === true ||
    el.getAttribute('disabled') !== null ||
    el.getAttribute('aria-disabled') === 'true' ||
    el.classList.contains('disabled') ||
    el.classList.contains('Polaris-Button--disabled')
  );
}

function findNextPageButton() {
  const candidates = Array.from(
    document.querySelectorAll(
      'button, a[role="button"], [aria-label*="next" i], [data-testid*="next" i], nav button, [class*="pagination" i] button, [class*="pagination" i] a'
    )
  );

  for (const el of candidates) {
    if (!el.offsetParent && el.getClientRects().length === 0) continue;
    if (el.closest(`#${TOOLBAR_ID}`) || el.closest('#mock-test-guide-panel')) continue;

    const ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
    const titleAttr = (el.getAttribute('title') || '').toLowerCase();
    const testId = (el.getAttribute('data-testid') || '').toLowerCase();
    const dataDir = (el.getAttribute('data-page-dir') || '').toLowerCase();
    const text = cleanCellText(el.innerText || el.textContent || '').toLowerCase();

    let isNextControl =
      ariaLabel.includes('next') ||
      titleAttr.includes('next') ||
      testId.includes('next') ||
      dataDir === 'next' ||
      text === 'next' ||
      text === 'next page' ||
      text === '>' ||
      text === '›' ||
      text === '→';

    if (!isNextControl && text === '' && el.querySelector('svg')) {
      const parentNav = el.closest('nav, [class*="pagination" i], [role="navigation"]');
      if (parentNav) {
        const navButtons = Array.from(parentNav.querySelectorAll('button, a[role="button"]')).filter(
          (b) => b.offsetParent || b.getClientRects().length > 0
        );
        if (navButtons.length >= 2 && navButtons[navButtons.length - 1] === el) {
          isNextControl = true;
        }
      }
    }

    if (!isNextControl) continue;
    if (isControlDisabled(el)) return null;
    return el;
  }

  return null;
}

function findPrevOrFirstPageControl() {
  const candidates = Array.from(
    document.querySelectorAll(
      'button, a[role="button"], [aria-label*="prev" i], [aria-label*="first" i], [data-testid*="prev" i], nav button, [class*="pagination" i] button'
    )
  );

  let firstBtn = null;
  let prevBtn = null;

  for (const el of candidates) {
    if (!el.offsetParent && el.getClientRects().length === 0) continue;
    if (el.closest(`#${TOOLBAR_ID}`) || el.closest('#mock-test-guide-panel')) continue;

    const ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
    const titleAttr = (el.getAttribute('title') || '').toLowerCase();
    const testId = (el.getAttribute('data-testid') || '').toLowerCase();
    const dataDir = (el.getAttribute('data-page-dir') || '').toLowerCase();
    const text = cleanCellText(el.innerText || el.textContent || '').toLowerCase();

    if (
      ariaLabel.includes('first') ||
      titleAttr.includes('first') ||
      dataDir === 'first' ||
      text === '1' ||
      text === 'first'
    ) {
      if (!isControlDisabled(el)) firstBtn = el;
    }

    let isPrevControl =
      ariaLabel.includes('prev') ||
      titleAttr.includes('prev') ||
      testId.includes('prev') ||
      dataDir === 'prev' ||
      text === 'prev' ||
      text === 'previous' ||
      text === '<' ||
      text === '‹' ||
      text === '←';

    if (!isPrevControl && text === '' && el.querySelector('svg')) {
      const parentNav = el.closest('nav, [class*="pagination" i], [role="navigation"]');
      if (parentNav) {
        const navButtons = Array.from(parentNav.querySelectorAll('button, a[role="button"]')).filter(
          (b) => b.offsetParent || b.getClientRects().length > 0
        );
        if (navButtons.length >= 2 && navButtons[0] === el) {
          isPrevControl = true;
        }
      }
    }

    if (isPrevControl && !isControlDisabled(el)) {
      prevBtn = el;
    }
  }

  return { firstBtn, prevBtn };
}

async function returnToFirstPage(collectedPagesCount) {
  if (collectedPagesCount <= 1) return;
  for (let step = 0; step < collectedPagesCount + 2; step += 1) {
    const { firstBtn, prevBtn } = findPrevOrFirstPageControl();
    if (firstBtn) {
      const activeBefore = findPrimaryDataContainer();
      const sigBefore = getContainerSignature(activeBefore);
      firstBtn.click();
      await waitForContainerUpdate(sigBefore);
      return;
    }
    if (!prevBtn) {
      break;
    }
    const activeBefore = findPrimaryDataContainer();
    const sigBefore = getContainerSignature(activeBefore);
    prevBtn.click();
    const moved = await waitForContainerUpdate(sigBefore);
    if (!moved) break;
  }
}

function waitForContainerUpdate(previousSignature) {
  return new Promise((resolve) => {
    const start = Date.now();
    const interval = setInterval(() => {
      if (cancelRequested) {
        clearInterval(interval);
        resolve(false);
        return;
      }
      const currentContainer = findPrimaryDataContainer();
      const currentSignature = getContainerSignature(currentContainer);
      if (currentSignature && currentSignature !== previousSignature) {
        clearInterval(interval);
        setTimeout(() => resolve(true), PAGE_SETTLE_DELAY_MS);
        return;
      }
      if (Date.now() - start >= PAGE_WAIT_TIMEOUT_MS) {
        clearInterval(interval);
        resolve(false);
      }
    }, 200);
  });
}

function buildDelimitedContent(headers, rows, delimiter) {
  const escapeField = (val) => {
    const str = String(val ?? '');
    if (delimiter === '\t') {
      return str.replace(/[\t\r\n]+/g, ' ');
    }
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [headers.map(escapeField).join(delimiter)];
  for (const row of rows) {
    lines.push(row.map(escapeField).join(delimiter));
  }
  return lines.join('\r\n');
}

function getTodayDateString() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function triggerFileDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function copyToClipboardSafe(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_err) {
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch (_err) {
    return false;
  }
}

function setToolbarStatus(bar, text, variant = 'normal') {
  const msgEl = bar.querySelector('.rse-status-msg');
  if (!msgEl) return;
  msgEl.textContent = text;
  msgEl.classList.remove('rse-error', 'rse-success');
  if (variant === 'error') msgEl.classList.add('rse-error');
  if (variant === 'success') msgEl.classList.add('rse-success');
}

function setToolbarCollectingState(bar, collecting) {
  isCollecting = collecting;
  const selectEl = bar.querySelector('.rse-select');
  const tsvBtn = bar.querySelector('[data-export-format="TSV"]');
  const csvBtn = bar.querySelector('[data-export-format="CSV"]');
  const cancelBtn = bar.querySelector('.rse-btn-cancel');

  if (selectEl) selectEl.disabled = collecting;
  if (tsvBtn) tsvBtn.disabled = collecting;
  if (csvBtn) csvBtn.disabled = collecting;
  if (cancelBtn) {
    cancelBtn.style.display = collecting ? 'inline-flex' : 'none';
  }
}

async function handleBulkCollect(bar, format) {
  if (isCollecting) return;

  const upgradeBtn = bar.querySelector('.rse-btn-upgrade');
  if (upgradeBtn) upgradeBtn.style.display = 'none';

  const authCheck = await sendMessage(MESSAGE_ACTIONS.EXECUTE_CORE_LOGIC);
  if (!authCheck || !authCheck.ok) {
    if (authCheck && authCheck.reason === 'DISABLED') {
      setToolbarStatus(bar, 'On-page controls are paused in popup settings.', 'error');
      return;
    }
    setToolbarStatus(bar, '7-day free trial ended. Upgrade to export unlimited subs.', 'error');
    if (upgradeBtn) upgradeBtn.style.display = 'inline-flex';
    return;
  }

  const initialContainer = findPrimaryDataContainer();
  if (!initialContainer) {
    setToolbarStatus(bar, 'No subscription table detected on this view.', 'error');
    return;
  }

  const selectEl = bar.querySelector('.rse-select');
  const filterMode = selectEl ? selectEl.value : 'ALL';
  const structure = extractStructureFromContainer(initialContainer);

  if (structure.columns.length === 0) {
    setToolbarStatus(bar, 'Unable to parse table columns.', 'error');
    return;
  }

  cancelRequested = false;
  setToolbarCollectingState(bar, true);

  const seenKeys = new Set();
  const collectedRows = [];
  let pageCount = 0;

  try {
    while (pageCount < MAX_PAGES && !cancelRequested) {
      pageCount += 1;
      const activeContainer = findPrimaryDataContainer();
      if (!activeContainer) break;

      const pageItems = extractCurrentPageRows(activeContainer, structure, filterMode);
      for (const item of pageItems) {
        if (!seenKeys.has(item.key)) {
          seenKeys.add(item.key);
          collectedRows.push(item.values);
        }
      }

      setToolbarStatus(
        bar,
        `Collecting Page ${pageCount} (${collectedRows.length} matching subs)...`
      );

      const nextBtn = findNextPageButton();
      if (!nextBtn || cancelRequested) {
        break;
      }

      const prevSig = getContainerSignature(activeContainer);
      nextBtn.click();
      const updated = await waitForContainerUpdate(prevSig);
      if (!updated) {
        break;
      }
    }

    if (pageCount > 1) {
      setToolbarStatus(bar, 'Returning to Page 1...');
      await returnToFirstPage(pageCount);
    }

    if (collectedRows.length === 0) {
      setToolbarStatus(
        bar,
        `Completed ${pageCount} page(s): 0 subscriptions matched "${filterMode}".`,
        'error'
      );
      return;
    }

    const dateStamp = getTodayDateString();

    if (format === 'TSV') {
      const tsvContent = buildDelimitedContent(structure.finalHeaders, collectedRows, '\t');
      const copied = await copyToClipboardSafe(tsvContent);
      const filename = `recharge-subs-export-${dateStamp}.tsv`;
      if (copied) {
        setToolbarStatus(
          bar,
          `Copied ${collectedRows.length} subs (${pageCount} pages) as TSV & returned to Page 1!`,
          'success'
        );
      } else {
        triggerFileDownload(tsvContent, filename, 'text/tab-separated-values;charset=utf-8;');
        setToolbarStatus(
          bar,
          `Exported ${collectedRows.length} subs (${pageCount} pages) to ${filename}.`,
          'success'
        );
      }
    } else {
      const csvBody = buildDelimitedContent(structure.finalHeaders, collectedRows, ',');
      const bomCsv = `\uFEFF${csvBody}`;
      const filename = `recharge-subs-export-${dateStamp}.csv`;
      triggerFileDownload(bomCsv, filename, 'text/csv;charset=utf-8;');
      setToolbarStatus(
        bar,
        `Downloaded ${collectedRows.length} subs (${pageCount} pages) to ${filename} & returned to Page 1.`,
        'success'
      );
    }
  } catch (_err) {
    setToolbarStatus(bar, 'Export interrupted due to a page structure change.', 'error');
  } finally {
    setToolbarCollectingState(bar, false);
    cancelRequested = false;
  }
}

function applyToolbarVisibility(isVisible) {
  controlsVisible = isVisible;
  const injectedNodes = document.querySelectorAll(`[${COMMON_INJECTED_ATTR}="1"]`);
  injectedNodes.forEach((node) => {
    if (isVisible) {
      node.removeAttribute('data-hidden');
      node.style.display = '';
    } else {
      node.setAttribute('data-hidden', 'true');
      node.style.display = 'none';
    }
  });
}

function createToolbarElement() {
  const bar = document.createElement('div');
  bar.id = TOOLBAR_ID;
  bar.setAttribute(TOOLBAR_ATTR, 'true');
  bar.setAttribute(COMMON_INJECTED_ATTR, '1');
  if (!controlsVisible) {
    bar.setAttribute('data-hidden', 'true');
    bar.style.display = 'none';
  }

  bar.innerHTML = `
    <div class="rse-left">
      <span class="rse-badge">Subs Bulk Exporter</span>
      <select class="rse-select" aria-label="Filter subscription status">
        <option value="ALL">Status: All</option>
        <option value="CANCELLED">Cancelled (Churned)</option>
        <option value="ACTIVE">Active</option>
        <option value="UPCOMING">Upcoming / Queued</option>
      </select>
      <button type="button" class="rse-btn rse-btn-primary" data-export-format="TSV">
        Collect Filtered Subs (TSV)
      </button>
      <button type="button" class="rse-btn rse-btn-secondary" data-export-format="CSV">
        Collect Filtered Subs (CSV)
      </button>
      <button type="button" class="rse-btn rse-btn-cancel">
        Cancel
      </button>
      <button type="button" class="rse-btn rse-btn-upgrade">
        Upgrade ($29.99/mo)
      </button>
    </div>
    <div class="rse-right">
      <span class="rse-status-msg">Ready to collect across pages</span>
    </div>
  `;

  const tsvBtn = bar.querySelector('[data-export-format="TSV"]');
  const csvBtn = bar.querySelector('[data-export-format="CSV"]');
  const cancelBtn = bar.querySelector('.rse-btn-cancel');
  const upgradeBtn = bar.querySelector('.rse-btn-upgrade');

  tsvBtn.addEventListener('click', () => handleBulkCollect(bar, 'TSV'));
  csvBtn.addEventListener('click', () => handleBulkCollect(bar, 'CSV'));
  cancelBtn.addEventListener('click', () => {
    cancelRequested = true;
    setToolbarStatus(bar, 'Stopping after current page...');
  });
  upgradeBtn.addEventListener('click', () => {
    sendMessage(MESSAGE_ACTIONS.TRIGGER_PAYMENT);
  });

  return bar;
}

async function ensureToolbarInjected() {
  if (isCollecting) return;

  const statusRes = await sendMessage(MESSAGE_ACTIONS.GET_USER_STATUS);
  if (statusRes && statusRes.ok && statusRes.status) {
    controlsVisible = statusRes.status.enabled !== false;
  }

  const existingBar = document.getElementById(TOOLBAR_ID);

  if (!isTargetListView()) {
    if (existingBar) existingBar.remove();
    return;
  }

  const container = findPrimaryDataContainer();
  if (!container) return;

  if (existingBar && existingBar.getAttribute(TOOLBAR_ATTR) === 'true') {
    applyToolbarVisibility(controlsVisible);
    return;
  }

  injectStyles();
  const toolbar = createToolbarElement();
  const scrollWrapper = container.element.closest('[class*="Scrollable"], [class*="table-responsive"], [style*="overflow"]');
  const anchorNode = scrollWrapper && scrollWrapper.parentNode ? scrollWrapper : container.element;

  if (anchorNode && anchorNode.parentNode) {
    anchorNode.parentNode.insertBefore(toolbar, anchorNode);
  }
}

function scheduleReinjectCheck() {
  if (reinjectTimer) clearTimeout(reinjectTimer);
  reinjectTimer = setTimeout(() => {
    ensureToolbarInjected();
  }, 250);
}

function hookHistoryApi() {
  if (window.__rseHistoryHooked) return;
  window.__rseHistoryHooked = true;

  const origPushState = history.pushState;
  const origReplaceState = history.replaceState;

  history.pushState = function (...args) {
    const result = origPushState.apply(this, args);
    scheduleReinjectCheck();
    return result;
  };

  history.replaceState = function (...args) {
    const result = origReplaceState.apply(this, args);
    scheduleReinjectCheck();
    return result;
  };

  window.addEventListener('popstate', scheduleReinjectCheck);
}

function setupControlVisibilityListeners() {
  try {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes[STORAGE_KEYS.EXTENSION_ENABLED]) {
        const nextVal = changes[STORAGE_KEYS.EXTENSION_ENABLED].newValue !== false;
        applyToolbarVisibility(nextVal);
        if (nextVal) {
          scheduleReinjectCheck();
        }
      }
    });
  } catch (_err) {
  }

  try {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message && message.action === 'TOGGLE_ON_PAGE_CONTROLS') {
        const nextVal = message.enabled !== false;
        applyToolbarVisibility(nextVal);
        if (nextVal) {
          scheduleReinjectCheck();
        }
        sendResponse({ ok: true, visible: nextVal });
        return true;
      }
      return false;
    });
  } catch (_err) {
  }
}

export function initAppPatch() {
  setupControlVisibilityListeners();
  hookHistoryApi();
  ensureToolbarInjected();

  if (observerInstance) {
    observerInstance.disconnect();
  }

  observerInstance = new MutationObserver(() => {
    if (!isCollecting) {
      scheduleReinjectCheck();
    }
  });

  if (document.body) {
    observerInstance.observe(document.body, {
      childList: true,
      subtree: true
    });
  }
}
