# Meal Ratings (HelloFresh & Yellow Picnic)

A Manifest V3 Chrome extension that overlays your personal Google Sheet meal ratings (1–10 color scale) onto **HelloFresh** (`hellofresh.com/store`) and **Yellow Picnic** (`yellowpicnic.com`) meal cards, with saved filters to dim low-rated or premium surcharge meals.

## What It Does

- **Site-Specific Activation**:
  - **HelloFresh**: Runs on `https://www.hellofresh.com/store*` meal selection pages and stays inactive on `/my-account/deliveries/menu*`.
  - **Yellow Picnic**: Runs on `https://yellowpicnic.com/*` meal pages (such as `/all-meals/` and `/customizable-meal-plans/`) whenever meal cards (`.cui-card`) are present.
- **Private Google Sheet Live Sync**: Fetches CSV exports directly from your Google Sheet using your active Chrome Google session (`credentials: 'include'`)—**no need to make your spreadsheet public**. Ratings are cached locally in `chrome.storage.local` and refresh automatically in the background when older than 30 seconds.
- **1–10 Color-Coded Rating Badges**: Displays a high-contrast pill badge in the upper-right corner of each rated meal card. Supports decimal/half-point averages while mapping colors to 10 discrete buckets (`Math.floor(score)` clamped `1–10`):
  - **8–10**: Green (pretty good → top tier)
  - **7**: Yellow (borderline)
  - **6**: Amber
  - **5**: Orange
  - **1–4**: Red-orange → deep crimson red
- **Hover Breakdown Tooltip**: Hovering any rating badge displays individual rater scores (using the column header names from your sheet), date, tasting notes, and previous rating history if you've rated the dish multiple times.
- **Saved Meal Filters (`Hide Rated < 7` & `Hide Premium Picks`)**:
  - Accessible from both the extension popup and an inline filter bar on the page, with state persisted in `chrome.storage.local`.
  - **Hide Premium Picks** (HelloFresh) catches surcharge prices (`+$X.XX`), `20-Min Premium`, `Chef Premium`, `Premium Picks`, `Family Feast`, `Gourmet`, and related labels.
  - **In-Place Dimming**: Filtered cards are muted in place (`opacity: 0.14`, `grayscale(100%)`, `pointer-events: none`) rather than collapsed (`display: none`), keeping HelloFresh's virtual-scroll grid stable.
- **Scroll-Ahead Preloading (HelloFresh)**: `page_preload.js` runs at `document_start` in the `MAIN` world to wrap `IntersectionObserver` and read HelloFresh's React Fiber `slots` / `activeItem` context, pre-identifying premium surcharges and `< 7` ratings before you scroll them into view.

---

## How to Structure Your Google Sheet

Your Google Sheet can stay **private** (just be signed into Google in Chrome with an account that has access to the sheet).

### Required Column Layout

Row 1 **must be a header row**. The extension reads data by fixed column position (Columns **A** through **F**) and automatically picks up your rater names from the headers in **Column C** and **Column D**:

| Column | Expected Header | Required? | Description |
| :---: | :--- | :---: | :--- |
| **A** | `Date` | Optional | Date you had the meal (shown in the hover tooltip, e.g. `12/10/26`). |
| **B** | `Meal` | **Required** | Meal name matching HelloFresh or Yellow Picnic (e.g. `Sticky Ponzu Salmon Rice Bowls`). |
| **C** | `<Rater 1 Name>` | Optional | First person's 1–10 rating (or `-` / blank). The header text (e.g. `Alex`) is used dynamically in the tooltip. |
| **D** | `<Rater 2 Name>` | Optional | Second person's 1–10 rating (or `-` / blank). The header text (e.g. `Sam`) is used dynamically in the tooltip. |
| **E** | `Average` | **Required*** | Average 1–10 score (e.g. `=IFERROR(AVERAGE(C2:D2), "-")`). *If left blank or `-`, the extension will automatically average any numeric score(s) in Columns C & D.* |
| **F** | `Notes` | Optional | Tasting notes shown in the hover tooltip (e.g. `Great sauce, add extra garlic`). |

#### Example Sheet

| Date | Meal | Alex | Sam | Average | Notes |
| :--- | :--- | :---: | :---: | :---: | :--- |
| 12/10/26 | Sticky Ponzu Salmon Rice Bowls | 9 | 8 | 8.5 | Great glaze |
| 12/08/26 | Creamy Tuscan Spaghetti & Meatballs | 7 | 7 | 7 | Good but heavy |
| 12/01/26 | Firecracker Chicken | - | 5 | 5 | Too spicy |

> **Tip**: Order your sheet newest-first if you rate the same meal more than once—the top row is shown on the badge, and earlier rows appear under **Previous** in the hover tooltip.

### Multiple Tabs (HelloFresh + Yellow Picnic)

You can keep HelloFresh and Yellow Picnic ratings in separate tabs within the same spreadsheet:
1. Open your Google Sheet in Chrome.
2. Look at the URL in your address bar:
   ```text
   https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit#gid=<TAB_GID>
   ```
3. Copy the **`<SPREADSHEET_ID>`** (or the entire URL) and each tab's numeric **`gid`** (the first tab is usually `0`; click your Yellow Picnic tab to see its `gid` in the URL).

---

## Installation & Setup

1. Open `chrome://extensions/` in Google Chrome.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select this extension folder.
4. Click the extension icon in your Chrome toolbar:
   - Paste your **Google Sheet ID** (or full sheet URL).
   - Enter your **HelloFresh Tab GID** (defaults to `0`; leave blank if you don't use HelloFresh).
   - Optionally enter your **Yellow Picnic GID** (leave blank if you don't use Yellow Picnic).
   - Click **Save & Sync**.
5. Make sure you are signed into Google in Chrome and open `https://www.hellofresh.com/store?...` or `https://yellowpicnic.com/all-meals/`.

## Project Structure

| File | Purpose |
| :--- | :--- |
| `manifest.json` | Manifest V3 configuration, permissions, and content script declarations (`MAIN` + isolated worlds). |
| `page_preload.js` | `MAIN`-world `document_start` script for HelloFresh that wraps `IntersectionObserver` and reads React Fiber meal metadata. |
| `content.js` | Matches meal cards against indexed ratings, injects rating badges/tooltips with dynamic rater names, renders the inline filter bar, and applies filters. |
| `styles.css` | Styles for the 1–10 badge color scale, hover tooltips, inline filter bar, and `.hf-card-filtered-out` dimming rules. |
| `background.js` | Service worker that fetches and parses Google Sheet CSV tabs using your configured Sheet ID and GIDs, with a 30-second cache TTL. |
| `popup.html` / `popup.js` | Extension popup for entering your Sheet ID / tab GIDs, toggling saved filters, viewing sync status, and manually syncing. |
| `icons/` | Extension icons (`16px`, `32px`, `48px`, `128px`, plus source `icon.svg`). |
