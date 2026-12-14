# ClearScan Studio - Smart Document Scanner

Self-hosted, zero-database web document scanner with 4-point perspective correction, adaptive paper whitening filters, offline Tesseract OCR, multi-language output translation, multi-page PDF/JPG export, and portable ZIP backup & restore.

## Quick Start (XAMPP)

1. Place this project folder at `C:\xampp\htdocs\clear_scanner`
2. Ensure PHP extensions `zip`, `gd`, `curl`, `json`, `mbstring`, and `fileinfo` are enabled in `php.ini` (enabled by default in XAMPP PHP 8.2)
3. Start **Apache** in the XAMPP Control Panel (no MySQL required — storage is file-based JSON + local page images)
4. Open http://localhost/clear_scanner/ in your browser
5. Click **Scan Document** (webcam) or **Import Image / PDF** to capture or upload your first document
6. Drag the 4 corner handles with the precision magnifier loupe, click **Apply Crop & Enhance**, choose a scanner filter (default: **Clear**), and click **Save Document**
7. Open any saved document to run **OCR**, export **PDF** or **JPG**, email/share, reorder or split pages, or back up your entire library as a `.zip` archive

## Features

- **Custom Studio Workspace UI** — Dark sidebar + command bar + grid/list views with one-click **Light / Dark theme** toggle
- **Multi-Source Capture** — Live webcam capture (front/rear camera switch, multi-page batch capture) + batch import of JPG, PNG, WebP, and multi-page PDFs (rendered via PDF.js)
- **Smart Edge Detection & 4-Point Perspective Warp** — Automatic Sobel-based document corner detection, interactive corner handles with a real-time crosshair **Magnifier Loupe**, 90° rotation, and bilinear homography straightening
- **6 Scanner Enhancement Filters** — `Original`, `Photo`, `Document`, `Clear` (integral-image adaptive background whitening), `Color`, and `Black & White`
- **Full Document & Folder Management** — Create/rename/delete folders, search by title or OCR text, sort by date/name/page count, multi-select batch move/merge/delete
- **Multi-Page Editing** — Reorder pages, re-crop/re-filter any page non-destructively (original capture is preserved), append pages via camera or import, and **Extract / Split Pages** into a new document
- **PDF & JPG Export** — Multi-page PDF export (A4, Letter, Legal, Auto Fit) with embedded live preview, download, print, Web Share, and **Email Document** modal (Gmail Web, Outlook Web, Mail App, Copy); JPG export with 10%–100% quality slider and multi-page ZIP bundling
- **Offline OCR + Language Translation** — Client-side Tesseract.js v5 OCR (no API key required) with single-page or all-page recognition, automatic output language translation (English, Simplified/Traditional Chinese, Malay, Japanese, Korean, Spanish, French, German), copy, save, and `.txt` export
- **Portable Backup & Restore** — Export all documents, pages, folder hierarchy, and OCR text into a single `.zip` archive, and restore using **Merge** or **Replace** mode

## Screenshots

| Document Library | Scan Editor — Corner Alignment |
|:---:|:---:|
| ![Document Library](docs/screenshots/01-library.png) | ![Corner Alignment](docs/screenshots/02-editor-crop.png) |

| Scan Editor — Enhance & Filters | Document Detail View |
|:---:|:---:|
| ![Enhance & Filters](docs/screenshots/03-editor-filter.png) | ![Document Detail](docs/screenshots/04-document-detail.png) |

| OCR & Language Conversion | PDF Export & Live Preview |
|:---:|:---:|
| ![OCR & Translation](docs/screenshots/05-ocr-translate.png) | ![PDF Export](docs/screenshots/06-pdf-export.png) |

## Folder Structure

```
clear_scanner/
├── assets/
│   ├── css/
│   │   └── style.css          Custom Nordic Slate & Emerald theme (Light & Dark)
│   └── js/
│       ├── image-engine.js    Auto edge detection, homography warp & 6 scanner filters
│       └── app.js             Workspace controller, camera, PDF/JPG export, OCR & backup UI
├── docs/
│   └── screenshots/           Real application screenshots
├── storage/                   Auto-created local data store (gitignored for privacy)
│   ├── data.json              Folders, documents & OCR metadata
│   └── pages/                 Original and processed page images
├── api.php                    PHP 8 REST API & ZIP backup/restore backend
├── index.php                  Main application entry point
├── .gitignore                 Hides private scans, backups & local environment files
├── LICENSE                    MIT License
└── README.md
```

## 1. XAMPP Setup

1. Copy this folder to `C:\xampp\htdocs\clear_scanner`
2. Open XAMPP Control Panel and start **Apache**
3. Verify `storage/` is writable by Apache (automatically created on first request)
4. Visit http://localhost/clear_scanner/

No database setup or `.env` configuration is required. All document metadata is stored in `storage/data.json` with file locking (`LOCK_EX`), and page images are saved in `storage/pages/`.

## 2. Scanning & Enhancing Documents

1. Click **Scan Document** (uses browser `getUserMedia` webcam) or **Import Image / PDF**
2. In **1. Adjust Corners**, drag the 4 corner handles to match the paper edges — a zoomed crosshair loupe appears automatically while dragging — or click **Auto Detect** / **Reset Full**
3. Click **Apply Crop & Enhance** to run 4-point perspective straightening
4. In **2. Enhance & Filter**, pick one of the 6 filters:
   - **Clear** (default) — removes uneven lighting and shadows, whitens paper background, keeps text sharp
   - **Document** — brightens paper while preserving natural tones
   - **Color** — whitens background and boosts color saturation for stamps, charts, and highlights
   - **Black & White** — high-contrast adaptive monochrome ideal for printing and OCR
   - **Photo** — natural contrast enhancement for photographs
   - **Original** — unprocessed cropped image
5. Click **Save Document**, enter a name, pick a folder, and save

## 3. OCR Text Recognition & Language Output

1. Open any saved document and click **OCR**
2. Select a **Page** (or click **All** to process every page) and choose your desired **Language**
3. Click **Recognize** to extract text via client-side **Tesseract.js**
4. With **Output & translate text into the selected language** checked, switching the language dropdown automatically converts the extracted text into your chosen language; uncheck it anytime to view the original raw OCR text
5. Click **Copy Text**, **Save Text** (indexed for library-wide search), or **Download .txt**

## 4. Exporting, Splitting, Merging & Emailing

- **Export PDF**: Choose `A4`, `Letter`, `Legal`, or `Auto (Fit to Image)`, inspect the live embedded PDF preview, then **Download PDF**, **Print**, **Share**, or **Email**
- **Export JPG**: Adjust JPEG quality (`10%–100%`), select specific pages, and download a single `.jpg` or a bundled `.zip`
- **Extract / Split Pages**: Open a document's More menu (`⋮`) → **Extract / Split Pages** to copy or move selected pages into a new document
- **Merge Documents / PDF**: Use **Merge Documents / PDF** in the sidebar (or select multiple documents in **Select** mode) to combine multiple scans into one multi-page document
- **Email Document**: Opens an integrated compose modal with **Open in Gmail**, **Outlook Web**, **Mail App**, and **Copy Content**, plus automatic attachment download

## 5. Backup & Restore

Open **Backup & Restore** from the left sidebar:
- **Create Backup**: Click **Download Backup (.zip)** to package `data.json`, all original/processed page images, folder hierarchy, and OCR text into a portable ZIP archive
- **Restore from Backup**: Upload a previously exported `.zip` file and choose:
  - **Merge with existing documents** — imports folders and documents without overwriting your current library
  - **Replace all existing documents** — clears the current library and restores the exact backup state

## 6. Requirements & PHP Extensions

- **PHP**: 8.0+ (tested on PHP 8.2.12 in XAMPP)
- **Required PHP extensions**: `zip` (for backup/restore), `json`, `curl` (for translation endpoint)
- **Browser**: Modern Chrome, Edge, Firefox, or Safari (HTTPS or `localhost` required for webcam access)

## System Flow

1. User captures via webcam or imports images / multi-page PDFs
2. `image-engine.js` runs auto corner detection, 4-point homography warp, and selected scanner filter on HTML5 Canvas
3. `api.php` stores both original and processed page images in `storage/pages/` and updates `storage/data.json`
4. User organizes documents into folders, searches by title or OCR text, splits/merges documents, and exports PDF or JPG
5. Optional Tesseract.js OCR extracts text client-side and persists it to `storage/data.json`
6. Backup & Restore packages or unpacks the full library using PHP `ZipArchive`

## Privacy & Security Notes

- **Local-first storage**: All scanned documents, page images, and OCR data remain on your local server inside `storage/`
- **Git privacy protection**: `.gitignore` excludes `storage/data.json`, `storage/pages/*`, exported `.zip`/`.pdf`/image files, `.env` files, and editor settings so private scans are never accidentally committed
- **Path sanitization**: All file operations sanitize filenames with `basename()` and store generated random IDs to prevent path traversal
- **Concurrent write safety**: JSON library updates use exclusive file locking (`LOCK_EX`)
- **Offline OCR**: Tesseract.js runs directly in the browser without requiring any third-party API keys

## License

This project is licensed under the [MIT License](LICENSE).
#   C l e a r - S c a n n e r  
 