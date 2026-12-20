document.addEventListener('DOMContentLoaded', () => {
  const spreadsheetIdInput = document.getElementById('spreadsheetIdInput');
  const hfTabInput = document.getElementById('hfTabInput');
  const ypTabInput = document.getElementById('ypTabInput');
  const mealCountEl = document.getElementById('mealCount');
  const ypMealCountEl = document.getElementById('ypMealCount');
  const syncSourceEl = document.getElementById('syncSource');
  const lastSyncEl = document.getElementById('lastSync');
  const saveSyncBtn = document.getElementById('saveSyncBtn');
  const openSheetLink = document.getElementById('openSheetLink');
  const statusNoteEl = document.getElementById('statusNote');
  const hideBelow7Checkbox = document.getElementById('hideBelow7');
  const hidePremiumCheckbox = document.getElementById('hidePremium');

  // Load saved filter preferences
  chrome.storage.local.get(['filterSettings'], (res) => {
    const settings = res.filterSettings || { hideBelow7: false, hidePremium: false };
    hideBelow7Checkbox.checked = Boolean(settings.hideBelow7);
    hidePremiumCheckbox.checked = Boolean(settings.hidePremium);
  });

  function saveFilterSettings() {
    const filterSettings = {
      hideBelow7: hideBelow7Checkbox.checked,
      hidePremium: hidePremiumCheckbox.checked
    };
    chrome.storage.local.set({ filterSettings });
  }

  hideBelow7Checkbox.addEventListener('change', saveFilterSettings);
  hidePremiumCheckbox.addEventListener('change', saveFilterSettings);

  function updateOpenSheetLink(cfg) {
    const id = cfg && cfg.spreadsheetId ? cfg.spreadsheetId.trim() : '';
    if (id) {
      openSheetLink.href = `https://docs.google.com/spreadsheets/d/${id}/edit`;
      openSheetLink.classList.remove('disabled');
    } else {
      openSheetLink.href = '#';
      openSheetLink.classList.add('disabled');
    }
  }

  function renderState(data, populateInputs = false) {
    if (!data) return;

    if (populateInputs && data.sheetConfig) {
      spreadsheetIdInput.value = data.sheetConfig.spreadsheetId || '';
      const hfTab = data.sheetConfig.hfTabName || '';
      const ypTab = data.sheetConfig.ypTabName || '';
      // Leave inputs blank when using the default tab names so placeholders stay clean
      hfTabInput.value = hfTab && hfTab !== 'HelloFresh' ? hfTab : '';
      ypTabInput.value = ypTab && ypTab !== 'YellowPicnic' ? ypTab : '';
    }

    updateOpenSheetLink(data.sheetConfig);

    mealCountEl.textContent = data.hfCount ?? data.count ?? 0;
    ypMealCountEl.textContent = data.ypCount ?? 0;

    if (data.needsConfig || data.syncSource === 'not_configured') {
      syncSourceEl.textContent = 'Not Configured';
      syncSourceEl.style.color = '#d97706';
    } else if (data.syncSource === 'live_google_sheet') {
      syncSourceEl.textContent = 'Synced';
      syncSourceEl.style.color = '#067a46';
    } else {
      syncSourceEl.textContent = 'Sync Failed';
      syncSourceEl.style.color = '#b91c1c';
    }

    if (data.lastSyncedAt) {
      const d = new Date(data.lastSyncedAt);
      lastSyncEl.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } else {
      lastSyncEl.textContent = 'Never';
    }

    if (data.needsConfig || data.syncSource === 'not_configured') {
      statusNoteEl.textContent = 'Paste your Google Sheet URL or ID above and click Save & Sync.';
      statusNoteEl.className = 'note warn';
    } else if (data.syncError && data.syncSource !== 'live_google_sheet') {
      statusNoteEl.textContent = `Sync error: ${data.syncError}`;
      statusNoteEl.className = 'note warn';
    } else {
      statusNoteEl.textContent = 'Active on hellofresh.com/store and yellowpicnic.com meal pages.';
      statusNoteEl.className = 'note';
    }
  }

  chrome.runtime.sendMessage({ type: 'GET_RATINGS' }, (resp) => {
    renderState(resp, true);
  });

  saveSyncBtn.addEventListener('click', () => {
    saveSyncBtn.disabled = true;
    saveSyncBtn.textContent = 'Syncing...';

    const sheetConfig = {
      spreadsheetId: spreadsheetIdInput.value,
      hfTabName: hfTabInput.value,
      ypTabName: ypTabInput.value
    };

    chrome.runtime.sendMessage({ type: 'SAVE_CONFIG', sheetConfig }, (resp) => {
      saveSyncBtn.disabled = false;
      saveSyncBtn.textContent = 'Save & Sync';
      renderState(resp, true);
    });
  });
});
