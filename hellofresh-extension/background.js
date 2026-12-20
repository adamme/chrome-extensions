const DEFAULT_SHEET_CONFIG = {
  spreadsheetId: '',
  hfTabName: 'HelloFresh',
  ypTabName: 'YellowPicnic'
};

/**
 * Extract a bare Google Spreadsheet ID from either a full Sheets URL or a raw ID string.
 */
function normalizeSpreadsheetId(input) {
  const raw = (input || '').trim();
  if (!raw) return '';
  const urlMatch = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }
  return raw.replace(/[^a-zA-Z0-9-_]/g, '');
}

function normalizeTabName(input, fallback) {
  const raw = (input ?? '').toString().trim();
  return raw || fallback;
}

function getCsvEndpoints(spreadsheetId, tabName) {
  // Support numeric GID as a fallback if a user enters digits, otherwise fetch by tab name
  if (/^\d+$/.test(tabName)) {
    return [
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${tabName}`,
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&headers=1&gid=${tabName}`
    ];
  }
  const encoded = encodeURIComponent(tabName);
  return [
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&headers=1&sheet=${encoded}`
  ];
}

/**
 * RFC-4180 compliant CSV parser that handles quoted multiline strings and commas.
 */
function parseCSV(csvText) {
  const rows = [];
  let currentRow = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentVal += '"';
        i++; // skip escaped quote
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentVal += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentVal);
        currentVal = '';
      } else if (char === '\r' && nextChar === '\n') {
        currentRow.push(currentVal);
        rows.push(currentRow);
        currentRow = [];
        currentVal = '';
        i++; // skip \n
      } else if (char === '\n' || char === '\r') {
        currentRow.push(currentVal);
        rows.push(currentRow);
        currentRow = [];
        currentVal = '';
      } else {
        currentVal += char;
      }
    }
  }

  if (currentVal.length > 0 || currentRow.length > 0) {
    currentRow.push(currentVal);
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Convert parsed CSV rows into structured rating records.
 * Expected column positions:
 *   Col A (0) = Date
 *   Col B (1) = Meal
 *   Col C (2) = Rater 1 (header name read dynamically from row 1)
 *   Col D (3) = Rater 2 (header name read dynamically from row 1)
 *   Col E (4) = Average
 *   Col F (5) = Notes
 */
function rowsToRecords(rows) {
  if (!rows || rows.length < 2) return [];

  const headerRow = rows[0] || [];
  const rater1Name = (headerRow[2] || '').trim() || 'Rater 1';
  const rater2Name = (headerRow[3] || '').trim() || 'Rater 2';

  const mealColIndex = 1; // Column B
  const avgColIndex = 4;  // Column E

  const records = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length <= mealColIndex) continue;

    const meal = (r[mealColIndex] || '').trim();
    if (!meal) continue;

    const rater1Score = (r[2] || '').trim();
    const rater2Score = (r[3] || '').trim();
    let avgStr = (r[avgColIndex] || '').trim();
    let avgVal = (avgStr && avgStr !== '-') ? parseFloat(avgStr) : NaN;

    // If Column E is "-" or blank because one rater entered "-" while the other entered a number,
    // compute the average from any valid numeric score(s) in Columns C/D.
    if (isNaN(avgVal)) {
      const numericScores = [rater1Score, rater2Score]
        .filter(s => s && s !== '-')
        .map(s => parseFloat(s))
        .filter(n => !isNaN(n));
      if (numericScores.length > 0) {
        avgVal = numericScores.reduce((a, b) => a + b, 0) / numericScores.length;
        avgStr = String(avgVal);
      }
    }

    if (isNaN(avgVal)) continue;

    const raters = [];
    if (rater1Score && rater1Score !== '-') {
      raters.push({ name: rater1Name, score: rater1Score });
    }
    if (rater2Score && rater2Score !== '-') {
      raters.push({ name: rater2Name, score: rater2Score });
    }

    records.push({
      date: (r[0] || '').trim(),
      meal: meal,
      raters: raters,
      average: avgVal,
      averageRaw: avgStr,
      notes: (r[5] || '').trim()
    });
  }

  return records;
}

async function fetchTabRecords(spreadsheetId, tabName) {
  if (!spreadsheetId || !tabName) {
    return { ok: false, skipped: true, records: [], error: null };
  }

  const endpoints = getCsvEndpoints(spreadsheetId, tabName);
  let lastError = null;

  for (const url of endpoints) {
    try {
      const response = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store'
      });

      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        continue;
      }

      const contentType = response.headers.get('content-type') || '';
      const text = await response.text();

      // Make sure we didn't get redirected to an HTML Google Sign-In page
      if (text.trim().startsWith('<!DOCTYPE html') || text.trim().startsWith('<html') || contentType.includes('text/html')) {
        lastError = 'Not signed into Google in Chrome (or no access to sheet)';
        continue;
      }

      const rows = parseCSV(text);
      const records = rowsToRecords(rows);
      return { ok: true, skipped: false, records, error: null };
    } catch (err) {
      lastError = err.message || String(err);
    }
  }

  return { ok: false, skipped: false, records: null, error: lastError };
}

async function getStoredConfig() {
  const data = await chrome.storage.local.get(['sheetConfig']);
  const cfg = data.sheetConfig || {};
  return {
    spreadsheetId: normalizeSpreadsheetId(cfg.spreadsheetId || ''),
    hfTabName: normalizeTabName(cfg.hfTabName, DEFAULT_SHEET_CONFIG.hfTabName),
    ypTabName: normalizeTabName(cfg.ypTabName, DEFAULT_SHEET_CONFIG.ypTabName)
  };
}

async function syncFromGoogleSheet() {
  const sheetConfig = await getStoredConfig();

  if (!sheetConfig.spreadsheetId) {
    const emptyMeta = {
      ratings: [],
      ypRatings: [],
      lastSyncedAt: null,
      syncSource: 'not_configured',
      syncError: 'Enter your Google Sheet ID in the extension popup.',
      count: 0,
      ypCount: 0
    };
    await chrome.storage.local.set(emptyMeta);
    return { ok: false, needsConfig: true, sheetConfig, ...emptyMeta };
  }

  const [hfRes, ypRes, existing] = await Promise.all([
    fetchTabRecords(sheetConfig.spreadsheetId, sheetConfig.hfTabName),
    fetchTabRecords(sheetConfig.spreadsheetId, sheetConfig.ypTabName),
    chrome.storage.local.get(['ratings', 'ypRatings', 'lastSyncedAt', 'syncSource'])
  ]);

  const hfRatings = hfRes.ok ? hfRes.records : (hfRes.skipped ? [] : (existing.ratings || []));
  const ypRatings = ypRes.ok ? ypRes.records : (ypRes.skipped ? [] : (existing.ypRatings || []));

  const anyLive = hfRes.ok || ypRes.ok;
  const syncError = anyLive ? null : (hfRes.error || ypRes.error || 'Could not sync sheet');
  const syncSource = anyLive
    ? 'live_google_sheet'
    : (existing.syncSource === 'live_google_sheet' ? 'live_google_sheet' : 'error');

  const syncMeta = {
    ratings: hfRatings,
    ypRatings: ypRatings,
    lastSyncedAt: anyLive ? Date.now() : (existing.lastSyncedAt || null),
    syncSource,
    syncError,
    count: hfRatings.length,
    ypCount: ypRatings.length
  };

  await chrome.storage.local.set(syncMeta);
  return { ok: anyLive, needsConfig: false, sheetConfig, error: syncError, ...syncMeta };
}

// Initial load on install/startup
chrome.runtime.onInstalled.addListener(() => {
  syncFromGoogleSheet();
});

chrome.runtime.onStartup.addListener(() => {
  syncFromGoogleSheet();
});

// Listen for messages from content script or popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_RATINGS') {
    const site = message.site || 'hellofresh';
    chrome.storage.local.get(['sheetConfig', 'ratings', 'ypRatings', 'lastSyncedAt', 'syncSource', 'syncError'], async (data) => {
      const sheetConfig = await getStoredConfig();
      if (!sheetConfig.spreadsheetId) {
        sendResponse({
          ok: false,
          needsConfig: true,
          sheetConfig,
          ratings: [],
          lastSyncedAt: null,
          syncSource: 'not_configured',
          syncError: 'Enter your Google Sheet ID in the extension popup.',
          count: 0,
          hfCount: 0,
          ypCount: 0
        });
        return;
      }

      const CACHE_TTL_MS = 30 * 1000; // Refresh automatically in background if older than 30 seconds
      const isStale = !data.lastSyncedAt || (Date.now() - data.lastSyncedAt > CACHE_TTL_MS);

      const hfRatings = Array.isArray(data.ratings) ? data.ratings : [];
      const ypRatings = Array.isArray(data.ypRatings) ? data.ypRatings : [];

      if (!data.lastSyncedAt) {
        const result = await syncFromGoogleSheet();
        const siteRatings = site === 'yellowpicnic' ? result.ypRatings : result.ratings;
        sendResponse({
          ...result,
          ratings: siteRatings,
          hfCount: result.count,
          ypCount: result.ypCount
        });
      } else {
        const siteRatings = site === 'yellowpicnic' ? ypRatings : hfRatings;
        sendResponse({
          ok: true,
          needsConfig: false,
          sheetConfig,
          ratings: siteRatings,
          lastSyncedAt: data.lastSyncedAt,
          syncSource: data.syncSource,
          syncError: data.syncError,
          count: hfRatings.length,
          hfCount: hfRatings.length,
          ypCount: ypRatings.length
        });
        if (isStale || message.forceRefresh) {
          syncFromGoogleSheet();
        }
      }
    });
    return true; // async response
  }

  if (message.type === 'SAVE_CONFIG') {
    const nextConfig = {
      spreadsheetId: normalizeSpreadsheetId(message.sheetConfig?.spreadsheetId || ''),
      hfTabName: normalizeTabName(message.sheetConfig?.hfTabName, DEFAULT_SHEET_CONFIG.hfTabName),
      ypTabName: normalizeTabName(message.sheetConfig?.ypTabName, DEFAULT_SHEET_CONFIG.ypTabName)
    };
    chrome.storage.local.set({ sheetConfig: nextConfig }, () => {
      syncFromGoogleSheet().then(result => {
        sendResponse({
          ...result,
          hfCount: result.count,
          ypCount: result.ypCount
        });
      });
    });
    return true;
  }

  if (message.type === 'FORCE_SYNC') {
    syncFromGoogleSheet().then(result => {
      sendResponse({
        ...result,
        hfCount: result.count,
        ypCount: result.ypCount
      });
    });
    return true;
  }
});
