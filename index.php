<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>ClearScan Studio — Smart Document Scanner</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="assets/css/style.css">
    <!-- Third-party client-side engines -->
    <script src="https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"></script>
</head>
<body>
    <!-- Hidden Global File Inputs -->
    <input type="file" id="globalFileInput" accept="image/*,application/pdf" multiple hidden>
    <input type="file" id="appendFileInput" accept="image/*,application/pdf" multiple hidden>
    <input type="file" id="cameraGalleryInput" accept="image/*" multiple hidden>

    <!-- ==================== MAIN APP SHELL ==================== -->
    <div id="appShell" class="app-shell">
        <!-- Mobile Sidebar Backdrop -->
        <div id="sidebarBackdrop" class="sidebar-backdrop hidden"></div>

        <!-- Left Navigation Sidebar -->
        <aside id="sidebar" class="sidebar">
            <div class="sidebar-brand">
                <div class="brand-mark">
                    <i data-lucide="scan-line"></i>
                </div>
                <div class="brand-text">
                    <span class="brand-title">ClearScan</span>
                    <span class="brand-badge">STUDIO</span>
                </div>
                <button id="btnCloseSidebar" class="icon-btn mobile-only" title="Close menu">
                    <i data-lucide="x"></i>
                </button>
            </div>

            <div class="sidebar-primary-actions">
                <button id="btnNavScan" class="btn-primary-action">
                    <i data-lucide="camera"></i>
                    <span>Scan Document</span>
                </button>
                <button id="btnNavImport" class="btn-secondary-action">
                    <i data-lucide="file-up"></i>
                    <span>Import Image / PDF</span>
                </button>
            </div>

            <nav class="sidebar-nav">
                <div class="nav-section">
                    <div class="nav-section-label">WORKSPACE</div>
                    <button id="navAllDocs" class="nav-item active" data-folder="all">
                        <i data-lucide="layers"></i>
                        <span class="nav-item-text">All Documents</span>
                        <span id="badgeAllCount" class="nav-count">0</span>
                    </button>
                    <button id="navUnfiledDocs" class="nav-item" data-folder="unfiled">
                        <i data-lucide="inbox"></i>
                        <span class="nav-item-text">Unfiled</span>
                        <span id="badgeUnfiledCount" class="nav-count">0</span>
                    </button>
                </div>

                <div class="nav-section">
                    <div class="nav-section-header">
                        <span class="nav-section-label">FOLDERS</span>
                        <button id="btnSidebarNewFolder" class="nav-add-btn" title="New Folder">
                            <i data-lucide="folder-plus"></i>
                        </button>
                    </div>
                    <div id="sidebarFolderList" class="folder-list">
                        <!-- Dynamically populated -->
                    </div>
                </div>

                <div class="nav-section">
                    <div class="nav-section-label">TOOLS</div>
                    <button id="btnNavMerge" class="nav-item">
                        <i data-lucide="git-merge"></i>
                        <span class="nav-item-text">Merge Documents / PDF</span>
                    </button>
                    <button id="btnNavBackup" class="nav-item">
                        <i data-lucide="hard-drive-download"></i>
                        <span class="nav-item-text">Backup &amp; Restore</span>
                    </button>
                </div>
            </nav>

            <div class="sidebar-footer">
                <div class="storage-card">
                    <div class="storage-row">
                        <span class="storage-label">Local Library</span>
                        <span id="storageSizeText" class="storage-value">0 KB</span>
                    </div>
                    <div class="storage-meta">
                        <span id="storageDocPages">0 docs · 0 pages</span>
                    </div>
                </div>
            </div>
        </aside>

        <!-- Right Main Workspace -->
        <main class="main-workspace">
            <!-- ===== LIBRARY VIEW ===== -->
            <section id="viewLibrary" class="workspace-view">
                <header class="topbar">
                    <div class="topbar-left">
                        <button id="btnOpenSidebar" class="icon-btn mobile-only" title="Menu">
                            <i data-lucide="menu"></i>
                        </button>
                        <div class="search-box">
                            <i data-lucide="search" class="search-icon"></i>
                            <input type="text" id="searchInput" placeholder="Search documents or OCR text...">
                            <button id="btnClearSearch" class="search-clear hidden" title="Clear search">
                                <i data-lucide="x"></i>
                            </button>
                        </div>
                    </div>
                    <div class="topbar-right">
                        <div class="select-wrapper">
                            <i data-lucide="arrow-up-down" class="select-icon"></i>
                            <select id="sortSelect" title="Sort documents">
                                <option value="recent">Recent First</option>
                                <option value="oldest">Oldest First</option>
                                <option value="name_asc">Name (A–Z)</option>
                                <option value="name_desc">Name (Z–A)</option>
                                <option value="pages_desc">Most Pages</option>
                            </select>
                        </div>

                        <div class="segmented-control" role="group" aria-label="View mode">
                            <button id="btnViewGrid" class="seg-btn active" title="Grid view">
                                <i data-lucide="layout-grid"></i>
                            </button>
                            <button id="btnViewList" class="seg-btn" title="List view">
                                <i data-lucide="list"></i>
                            </button>
                        </div>

                        <button id="btnSelectMode" class="btn-outline-sm" title="Select Multiple">
                            <i data-lucide="check-square"></i>
                            <span class="hide-sm">Select</span>
                        </button>

                        <button id="btnThemeToggle" class="icon-btn" title="Toggle Dark/Light Theme">
                            <i data-lucide="moon"></i>
                        </button>
                    </div>
                </header>

                <!-- Sub-header / Folder Breadcrumb & Actions -->
                <div class="workspace-subheader">
                    <div class="subheader-title-wrap">
                        <h1 id="currentViewTitle" class="page-heading">All Documents</h1>
                        <span id="currentViewCount" class="count-pill">0 items</span>
                    </div>
                    <div class="subheader-actions">
                        <button id="btnSubNewFolder" class="btn-ghost-sm">
                            <i data-lucide="folder-plus"></i>
                            <span>New Folder</span>
                        </button>
                    </div>
                </div>

                <!-- Multi-select Batch Bar -->
                <div id="batchActionBar" class="batch-bar hidden">
                    <div class="batch-bar-left">
                        <button id="btnBatchSelectAll" class="btn-ghost-sm">
                            <i data-lucide="check-check"></i>
                            <span>Select All</span>
                        </button>
                        <span id="batchCountLabel" class="batch-count">0 selected</span>
                    </div>
                    <div class="batch-bar-right">
                        <button id="btnBatchMerge" class="btn-outline-sm">
                            <i data-lucide="git-merge"></i>
                            <span>Merge</span>
                        </button>
                        <button id="btnBatchMove" class="btn-outline-sm">
                            <i data-lucide="folder-input"></i>
                            <span>Move</span>
                        </button>
                        <button id="btnBatchDelete" class="btn-danger-sm">
                            <i data-lucide="trash-2"></i>
                            <span>Delete</span>
                        </button>
                        <button id="btnBatchCancel" class="icon-btn" title="Exit selection">
                            <i data-lucide="x"></i>
                        </button>
                    </div>
                </div>

                <!-- Documents Container -->
                <div class="workspace-scroll">
                    <!-- Empty State -->
                    <div id="emptyState" class="empty-state hidden">
                        <div class="empty-illustration">
                            <i data-lucide="file-scan"></i>
                        </div>
                        <h2>Your Workspace Is Ready</h2>
                        <p>Capture a paper document using your camera or import existing images and PDFs to enhance, OCR, and organize.</p>
                        <div class="empty-actions">
                            <button id="btnEmptyScan" class="btn-primary">
                                <i data-lucide="camera"></i>
                                <span>Scan Document</span>
                            </button>
                            <button id="btnEmptyImport" class="btn-secondary">
                                <i data-lucide="upload"></i>
                                <span>Import Image / PDF</span>
                            </button>
                        </div>
                    </div>

                    <!-- Documents Grid / List -->
                    <div id="documentsContainer" class="documents-grid">
                        <!-- Dynamically populated -->
                    </div>
                </div>
            </section>

            <!-- ===== DOCUMENT DETAIL VIEW ===== -->
            <section id="viewDetail" class="workspace-view hidden">
                <header class="detail-topbar">
                    <div class="detail-topbar-left">
                        <button id="btnDetailBack" class="btn-ghost-sm">
                            <i data-lucide="arrow-left"></i>
                            <span>Back</span>
                        </button>
                        <div class="detail-title-group">
                            <h1 id="detailDocTitle" class="detail-title">Untitled Scan</h1>
                            <span id="detailDocMeta" class="detail-meta">0 pages</span>
                        </div>
                        <button id="btnDetailRename" class="icon-btn" title="Rename document">
                            <i data-lucide="pencil"></i>
                        </button>
                    </div>

                    <div class="detail-topbar-right">
                        <button id="btnDetailOcr" class="btn-outline-sm" title="OCR Text Recognition">
                            <i data-lucide="scan-text"></i>
                            <span>OCR</span>
                        </button>
                        <button id="btnDetailPdf" class="btn-primary-sm" title="Export PDF">
                            <i data-lucide="file-text"></i>
                            <span>Export PDF</span>
                        </button>
                        <button id="btnDetailJpg" class="btn-outline-sm" title="Export JPG">
                            <i data-lucide="image"></i>
                            <span>Export JPG</span>
                        </button>

                        <div class="dropdown-wrap">
                            <button id="btnDetailMore" class="icon-btn" title="More actions">
                                <i data-lucide="more-vertical"></i>
                            </button>
                            <div id="detailMoreMenu" class="dropdown-menu hidden">
                                <button class="dropdown-item" data-detail-action="add_camera">
                                    <i data-lucide="camera"></i>
                                    <span>Add Page (Camera)</span>
                                </button>
                                <button class="dropdown-item" data-detail-action="add_import">
                                    <i data-lucide="file-plus"></i>
                                    <span>Add Page (Import)</span>
                                </button>
                                <div class="dropdown-divider"></div>
                                <button class="dropdown-item" data-detail-action="export_jpg">
                                    <i data-lucide="image"></i>
                                    <span>Export JPG</span>
                                </button>
                                <button class="dropdown-item" data-detail-action="split">
                                    <i data-lucide="scissors"></i>
                                    <span>Extract / Split Pages</span>
                                </button>
                                <button class="dropdown-item" data-detail-action="move">
                                    <i data-lucide="folder-input"></i>
                                    <span>Move to Folder</span>
                                </button>
                                <button class="dropdown-item" data-detail-action="email">
                                    <i data-lucide="mail"></i>
                                    <span>Email Document</span>
                                </button>
                                <button class="dropdown-item" data-detail-action="print">
                                    <i data-lucide="printer"></i>
                                    <span>Print PDF</span>
                                </button>
                                <div class="dropdown-divider"></div>
                                <button class="dropdown-item danger" data-detail-action="delete">
                                    <i data-lucide="trash-2"></i>
                                    <span>Delete Document</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </header>

                <div class="workspace-scroll">
                    <div class="detail-pages-toolbar">
                        <span class="hint-text">Click any page to preview full-size, or use page controls to re-crop, filter, reorder, or delete.</span>
                        <div class="detail-quick-add">
                            <button id="btnDetailQuickCamera" class="btn-ghost-sm">
                                <i data-lucide="camera"></i>
                                <span>Add via Camera</span>
                            </button>
                            <button id="btnDetailQuickImport" class="btn-ghost-sm">
                                <i data-lucide="plus"></i>
                                <span>Import Page</span>
                            </button>
                        </div>
                    </div>

                    <div id="detailPagesGrid" class="pages-grid">
                        <!-- Dynamically populated -->
                    </div>
                </div>
            </section>
        </main>
    </div>

    <!-- ==================== FULLSCREEN CAMERA CAPTURE STUDIO ==================== -->
    <div id="cameraOverlay" class="fullscreen-studio hidden">
        <header class="studio-header">
            <button id="btnCameraCancel" class="studio-btn-ghost">
                <i data-lucide="x"></i>
                <span>Cancel</span>
            </button>
            <div class="studio-title">Camera Capture</div>
            <button id="btnCameraSwitch" class="studio-icon-btn" title="Switch camera">
                <i data-lucide="refresh-cw"></i>
            </button>
        </header>

        <div class="camera-stage">
            <video id="cameraVideo" autoplay playsinline muted></video>
            <div class="camera-guide-frame">
                <span class="guide-corner tl"></span>
                <span class="guide-corner tr"></span>
                <span class="guide-corner bl"></span>
                <span class="guide-corner br"></span>
            </div>
            <div id="cameraErrorBanner" class="camera-error hidden">
                <i data-lucide="video-off"></i>
                <h3 id="cameraErrorTitle">Camera Unavailable</h3>
                <p id="cameraErrorMsg">Allow camera permission in your browser or import photos from your device gallery.</p>
                <button id="btnCameraFallbackImport" class="btn-primary">
                    <i data-lucide="image"></i>
                    <span>Import from Gallery</span>
                </button>
            </div>
        </div>

        <footer class="camera-footer">
            <button id="btnCameraGallery" class="studio-btn-outline">
                <i data-lucide="images"></i>
                <span>Gallery</span>
            </button>

            <button id="btnCameraShutter" class="shutter-btn" title="Capture page">
                <span class="shutter-inner"></span>
            </button>

            <button id="btnCameraNext" class="btn-primary" disabled>
                <span>Next (<span id="cameraCaptureCount">0</span>)</span>
                <i data-lucide="arrow-right"></i>
            </button>
        </footer>
    </div>

    <!-- ==================== FULLSCREEN 3-PANE SCAN EDITOR STUDIO ==================== -->
    <div id="editorOverlay" class="fullscreen-studio hidden">
        <header class="studio-header">
            <div class="studio-header-left">
                <button id="btnEditorCancel" class="studio-btn-ghost">
                    <i data-lucide="x"></i>
                    <span>Cancel</span>
                </button>
            </div>
            <div class="studio-mode-pills">
                <button id="tabEditorCrop" class="mode-pill active">
                    <i data-lucide="crop"></i>
                    <span>1. Adjust Corners</span>
                </button>
                <button id="tabEditorFilter" class="mode-pill">
                    <i data-lucide="sliders-horizontal"></i>
                    <span>2. Enhance &amp; Filter</span>
                </button>
            </div>
            <div class="studio-header-right">
                <button id="btnEditorSave" class="btn-primary-sm">
                    <i data-lucide="check"></i>
                    <span id="btnEditorSaveLabel">Save Document</span>
                </button>
            </div>
        </header>

        <div class="editor-body">
            <!-- Left Vertical Page Filmstrip -->
            <aside class="editor-filmstrip">
                <div class="filmstrip-header">
                    <span>Pages</span>
                    <div class="filmstrip-add-btns">
                        <button id="btnEditorAddCamera" class="studio-icon-btn sm" title="Add page via camera">
                            <i data-lucide="camera"></i>
                        </button>
                        <button id="btnEditorAddImport" class="studio-icon-btn sm" title="Import more pages">
                            <i data-lucide="plus"></i>
                        </button>
                    </div>
                </div>
                <div id="editorThumbList" class="filmstrip-list">
                    <!-- Dynamically populated -->
                </div>
            </aside>

            <!-- Center Canvas Stage -->
            <div class="editor-stage" id="editorStage">
                <div class="canvas-wrapper" id="canvasWrapper">
                    <canvas id="editorCanvas"></canvas>
                    <!-- Interactive Corner Overlay SVG & Handles -->
                    <svg id="cropOverlaySvg" class="crop-svg hidden"></svg>
                    <div id="cropHandlesLayer" class="crop-handles-layer hidden"></div>
                    <!-- Precision Magnifier Loupe -->
                    <div id="magnifierLoupe" class="magnifier-loupe hidden">
                        <canvas id="magnifierCanvas" width="140" height="140"></canvas>
                        <div class="loupe-crosshair"></div>
                    </div>
                </div>

                <!-- Processing Spinner Overlay -->
                <div id="editorProcessing" class="editor-processing hidden">
                    <div class="spinner"></div>
                    <span>Processing image...</span>
                </div>
            </div>

            <!-- Right Inspector Control Panel -->
            <aside class="editor-inspector">
                <!-- Crop Mode Controls -->
                <div id="inspectorCropPanel" class="inspector-panel">
                    <div class="inspector-section">
                        <h3>Corner Alignment</h3>
                        <p class="inspector-hint">Drag the 4 corner handles to align with document edges. Use the magnifier for precision.</p>
                        <div class="inspector-btn-grid">
                            <button id="btnCropAutoDetect" class="studio-btn-outline">
                                <i data-lucide="sparkles"></i>
                                <span>Auto Detect</span>
                            </button>
                            <button id="btnCropReset" class="studio-btn-outline">
                                <i data-lucide="maximize"></i>
                                <span>Reset Full</span>
                            </button>
                        </div>
                    </div>

                    <div class="inspector-section">
                        <h3>Orientation</h3>
                        <div class="inspector-btn-grid">
                            <button id="btnCropRotateL" class="studio-btn-outline">
                                <i data-lucide="rotate-ccw"></i>
                                <span>Rotate L</span>
                            </button>
                            <button id="btnCropRotateR" class="studio-btn-outline">
                                <i data-lucide="rotate-cw"></i>
                                <span>Rotate R</span>
                            </button>
                        </div>
                    </div>

                    <div class="inspector-section mt-auto">
                        <button id="btnApplyCrop" class="btn-primary full-width">
                            <i data-lucide="crop"></i>
                            <span>Apply Crop &amp; Enhance</span>
                        </button>
                    </div>
                </div>

                <!-- Filter Mode Controls -->
                <div id="inspectorFilterPanel" class="inspector-panel hidden">
                    <div class="inspector-section">
                        <h3>Enhancement Filter</h3>
                        <div id="filterOptionsList" class="filter-cards">
                            <button class="filter-card" data-filter="original">
                                <span class="filter-dot dot-original"></span>
                                <div class="filter-info">
                                    <strong>Original</strong>
                                    <small>Unprocessed capture</small>
                                </div>
                            </button>
                            <button class="filter-card" data-filter="photo">
                                <span class="filter-dot dot-photo"></span>
                                <div class="filter-info">
                                    <strong>Photo</strong>
                                    <small>Balanced natural color</small>
                                </div>
                            </button>
                            <button class="filter-card" data-filter="document">
                                <span class="filter-dot dot-document"></span>
                                <div class="filter-info">
                                    <strong>Document</strong>
                                    <small>Brightened readable page</small>
                                </div>
                            </button>
                            <button class="filter-card active" data-filter="clear">
                                <span class="filter-dot dot-clear"></span>
                                <div class="filter-info">
                                    <strong>Clear</strong>
                                    <small>White paper &amp; crisp text</small>
                                </div>
                            </button>
                            <button class="filter-card" data-filter="color">
                                <span class="filter-dot dot-color"></span>
                                <div class="filter-info">
                                    <strong>Color</strong>
                                    <small>Vivid ink &amp; clean background</small>
                                </div>
                            </button>
                            <button class="filter-card" data-filter="bw">
                                <span class="filter-dot dot-bw"></span>
                                <div class="filter-info">
                                    <strong>Black &amp; White</strong>
                                    <small>High-contrast monochrome</small>
                                </div>
                            </button>
                        </div>
                    </div>

                    <div class="inspector-section">
                        <h3>Adjustments</h3>
                        <div class="inspector-btn-grid">
                            <button id="btnFilterRotateL" class="studio-btn-outline">
                                <i data-lucide="rotate-ccw"></i>
                                <span>Rotate L</span>
                            </button>
                            <button id="btnFilterRotateR" class="studio-btn-outline">
                                <i data-lucide="rotate-cw"></i>
                                <span>Rotate R</span>
                            </button>
                        </div>
                        <button id="btnBackToCrop" class="studio-btn-outline full-width mt-2">
                            <i data-lucide="crop"></i>
                            <span>Re-adjust Corners</span>
                        </button>
                    </div>

                    <div class="inspector-section mt-auto">
                        <button id="btnFilterDone" class="btn-primary full-width">
                            <i data-lucide="check-circle-2"></i>
                            <span>Done &amp; Save</span>
                        </button>
                    </div>
                </div>
            </aside>
        </div>
    </div>

    <!-- ==================== MODALS ==================== -->

    <!-- 1. Save Scanned Document Modal -->
    <div id="modalSaveDoc" class="modal-backdrop hidden">
        <div class="modal-card modal-sm">
            <div class="modal-header">
                <h2>Save Scanned Document</h2>
                <button class="icon-btn modal-close" data-close-modal="modalSaveDoc"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label for="saveDocNameInput">Document Name</label>
                    <input type="text" id="saveDocNameInput" class="form-input" placeholder="Scan 2026-12-14 09:00">
                </div>
                <div class="form-group">
                    <label for="saveDocFolderSelect">Folder</label>
                    <select id="saveDocFolderSelect" class="form-select">
                        <option value="root">Root (No Folder)</option>
                    </select>
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn-ghost" data-close-modal="modalSaveDoc">Cancel</button>
                <button id="btnConfirmSaveDoc" class="btn-primary">Save</button>
            </div>
        </div>
    </div>

    <!-- 2. PDF Export Modal -->
    <div id="modalPdfExport" class="modal-backdrop hidden">
        <div class="modal-card modal-xl">
            <div class="modal-header">
                <h2>PDF Export</h2>
                <button class="icon-btn modal-close" data-close-modal="modalPdfExport"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="pdf-controls-row">
                    <div class="form-group flex-1">
                        <label for="pdfFilenameInput">Filename</label>
                        <input type="text" id="pdfFilenameInput" class="form-input">
                    </div>
                    <div class="form-group">
                        <label for="pdfPageSizeSelect">Page Size</label>
                        <select id="pdfPageSizeSelect" class="form-select">
                            <option value="a4">A4 (210 × 297 mm)</option>
                            <option value="letter">Letter (216 × 279 mm)</option>
                            <option value="legal">Legal (216 × 356 mm)</option>
                            <option value="auto">Auto (Fit to Image)</option>
                        </select>
                    </div>
                    <div class="form-group align-end">
                        <button id="btnPdfRegenerate" class="btn-primary">
                            <i data-lucide="refresh-cw"></i>
                            <span>Generate</span>
                        </button>
                    </div>
                </div>
                <div class="pdf-preview-box">
                    <iframe id="pdfPreviewFrame" title="PDF Preview"></iframe>
                    <div id="pdfPreviewLoading" class="preview-loading hidden">
                        <div class="spinner"></div>
                        <span>Generating PDF...</span>
                    </div>
                </div>
            </div>
            <div class="modal-footer space-between">
                <div class="footer-left-group">
                    <button id="btnPdfEmail" class="btn-outline-sm"><i data-lucide="mail"></i><span>Email</span></button>
                    <button id="btnPdfPrint" class="btn-outline-sm"><i data-lucide="printer"></i><span>Print</span></button>
                    <button id="btnPdfShare" class="btn-outline-sm"><i data-lucide="share-2"></i><span>Share</span></button>
                </div>
                <button id="btnPdfDownload" class="btn-primary">
                    <i data-lucide="download"></i>
                    <span>Download PDF</span>
                </button>
            </div>
        </div>
    </div>

    <!-- 3. Export JPG Modal -->
    <div id="modalJpgExport" class="modal-backdrop hidden">
        <div class="modal-card modal-md">
            <div class="modal-header">
                <h2>Export JPG</h2>
                <button class="icon-btn modal-close" data-close-modal="modalJpgExport"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <div class="label-row">
                        <label for="jpgQualitySlider">JPEG Quality</label>
                        <strong id="jpgQualityValue">92%</strong>
                    </div>
                    <input type="range" id="jpgQualitySlider" min="10" max="100" value="92" class="range-slider">
                </div>
                <div class="form-group">
                    <div class="label-row">
                        <label>Select Pages</label>
                        <button id="btnJpgToggleAll" class="text-link-btn">Toggle All</button>
                    </div>
                    <div id="jpgPagesChecklist" class="checklist-box"></div>
                </div>
            </div>
            <div class="modal-footer space-between">
                <div class="footer-left-group">
                    <button id="btnJpgShare" class="btn-outline-sm"><i data-lucide="share-2"></i><span>Share</span></button>
                    <button id="btnJpgEmail" class="btn-outline-sm"><i data-lucide="mail"></i><span>Email</span></button>
                </div>
                <button id="btnJpgDownload" class="btn-primary">
                    <i data-lucide="download"></i>
                    <span>Download JPG(s)</span>
                </button>
            </div>
        </div>
    </div>

    <!-- 4. OCR Text Recognition Modal -->
    <div id="modalOcr" class="modal-backdrop hidden">
        <div class="modal-card modal-lg">
            <div class="modal-header">
                <h2>OCR Text Recognition</h2>
                <button class="icon-btn modal-close" data-close-modal="modalOcr"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="ocr-controls-row">
                    <div class="form-group flex-1">
                        <label for="ocrPageSelect">Page</label>
                        <select id="ocrPageSelect" class="form-select"></select>
                    </div>
                    <div class="form-group flex-1">
                        <label for="ocrLangSelect">Language</label>
                        <select id="ocrLangSelect" class="form-select">
                            <option value="eng|en">English</option>
                            <option value="chi_sim+eng|zh-CN">Chinese (Simplified)</option>
                            <option value="chi_tra+eng|zh-TW">Chinese (Traditional)</option>
                            <option value="msa+eng|ms">Malay</option>
                            <option value="jpn+eng|ja">Japanese</option>
                            <option value="kor+eng|ko">Korean</option>
                            <option value="spa+eng|es">Spanish</option>
                            <option value="fra+eng|fr">French</option>
                            <option value="deu+eng|de">German</option>
                        </select>
                    </div>
                    <div class="form-group align-end ocr-run-btns">
                        <button id="btnOcrRecognize" class="btn-primary">
                            <i data-lucide="play"></i>
                            <span>Recognize</span>
                        </button>
                        <button id="btnOcrAll" class="btn-outline" title="Recognize all pages">
                            <i data-lucide="layers"></i>
                            <span>All</span>
                        </button>
                    </div>
                </div>

                <label class="checkbox-row" style="margin-bottom:10px;padding:4px 2px;">
                    <input type="checkbox" id="ocrAutoTranslate" checked>
                    <span>Output &amp; translate text into the selected language</span>
                </label>

                <div id="ocrProgressWrap" class="ocr-progress-wrap hidden">
                    <div class="progress-track">
                        <div id="ocrProgressBar" class="progress-fill" style="width: 0%"></div>
                    </div>
                    <div class="progress-meta">
                        <span id="ocrStatusText">Ready</span>
                        <span id="ocrPercentText">0%</span>
                    </div>
                </div>

                <div class="form-group">
                    <textarea id="ocrResultTextarea" class="ocr-textarea" placeholder="Select a page and click Recognize to extract text..."></textarea>
                </div>
            </div>
            <div class="modal-footer space-between">
                <button id="btnOcrDownloadTxt" class="btn-ghost-sm">
                    <i data-lucide="file-down"></i>
                    <span>Download .txt</span>
                </button>
                <div class="footer-right-group">
                    <button class="btn-ghost" data-close-modal="modalOcr">Close</button>
                    <button id="btnOcrCopy" class="btn-outline-sm">
                        <i data-lucide="copy"></i>
                        <span>Copy Text</span>
                    </button>
                    <button id="btnOcrSave" class="btn-primary">
                        <i data-lucide="save"></i>
                        <span>Save Text</span>
                    </button>
                </div>
            </div>
        </div>
    </div>

    <!-- 5. Extract / Split Pages Modal -->
    <div id="modalSplit" class="modal-backdrop hidden">
        <div class="modal-card modal-md">
            <div class="modal-header">
                <h2>Extract / Split Pages</h2>
                <button class="icon-btn modal-close" data-close-modal="modalSplit"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label for="splitNewNameInput">New Document Name</label>
                    <input type="text" id="splitNewNameInput" class="form-input">
                </div>
                <div class="form-group">
                    <label>Select Pages to Extract</label>
                    <div id="splitPagesChecklist" class="checklist-box"></div>
                </div>
                <label class="checkbox-row">
                    <input type="checkbox" id="splitRemoveOriginal">
                    <span>Remove extracted pages from original document</span>
                </label>
            </div>
            <div class="modal-footer">
                <button class="btn-ghost" data-close-modal="modalSplit">Cancel</button>
                <button id="btnConfirmSplit" class="btn-primary">Extract Pages</button>
            </div>
        </div>
    </div>

    <!-- 6. Merge Documents Modal -->
    <div id="modalMerge" class="modal-backdrop hidden">
        <div class="modal-card modal-md">
            <div class="modal-header">
                <h2>Merge Documents / PDF</h2>
                <button class="icon-btn modal-close" data-close-modal="modalMerge"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label for="mergeNewNameInput">Merged Document Name</label>
                    <input type="text" id="mergeNewNameInput" class="form-input" placeholder="Merged Scan">
                </div>
                <div class="form-group">
                    <label for="mergeFolderSelect">Target Folder</label>
                    <select id="mergeFolderSelect" class="form-select"></select>
                </div>
                <div class="form-group">
                    <label>Select Documents to Merge (at least 2)</label>
                    <div id="mergeDocsChecklist" class="checklist-box"></div>
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn-ghost" data-close-modal="modalMerge">Cancel</button>
                <button id="btnConfirmMerge" class="btn-primary">Merge Documents</button>
            </div>
        </div>
    </div>

    <!-- 7. Backup & Restore Modal -->
    <div id="modalBackup" class="modal-backdrop hidden">
        <div class="modal-card modal-md">
            <div class="modal-header">
                <h2>Backup &amp; Restore</h2>
                <button class="icon-btn modal-close" data-close-modal="modalBackup"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="backup-panel">
                    <div class="backup-panel-icon"><i data-lucide="archive"></i></div>
                    <div>
                        <h3>Create Backup</h3>
                        <p>Export all documents, pages, folder hierarchy, and OCR text into a portable ZIP archive.</p>
                        <button id="btnDownloadBackup" class="btn-primary mt-2">
                            <i data-lucide="download"></i>
                            <span>Download Backup (.zip)</span>
                        </button>
                    </div>
                </div>

                <div class="backup-panel mt-3">
                    <div class="backup-panel-icon"><i data-lucide="upload-cloud"></i></div>
                    <div class="flex-1">
                        <h3>Restore from Backup</h3>
                        <p>Select a previously exported ClearScan Studio backup ZIP file.</p>
                        <div class="form-group mt-2">
                            <input type="file" id="restoreZipInput" accept=".zip" class="file-input-styled">
                        </div>
                        <div class="form-group">
                            <select id="restoreModeSelect" class="form-select">
                                <option value="merge">Merge with existing documents</option>
                                <option value="replace">Replace all existing documents</option>
                            </select>
                        </div>
                        <button id="btnRestoreBackup" class="btn-secondary">
                            <i data-lucide="rotate-ccw"></i>
                            <span>Restore Backup</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <!-- 8. Folder Create / Rename Modal -->
    <div id="modalFolder" class="modal-backdrop hidden">
        <div class="modal-card modal-sm">
            <div class="modal-header">
                <h2 id="modalFolderTitle">New Folder</h2>
                <button class="icon-btn modal-close" data-close-modal="modalFolder"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label for="folderNameInput">Folder Name</label>
                    <input type="text" id="folderNameInput" class="form-input" placeholder="e.g. Receipts, Contracts, Notes">
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn-ghost" data-close-modal="modalFolder">Cancel</button>
                <button id="btnConfirmFolder" class="btn-primary">Save</button>
            </div>
        </div>
    </div>

    <!-- 9. Rename Document Modal -->
    <div id="modalRenameDoc" class="modal-backdrop hidden">
        <div class="modal-card modal-sm">
            <div class="modal-header">
                <h2>Rename Document</h2>
                <button class="icon-btn modal-close" data-close-modal="modalRenameDoc"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label for="renameDocInput">New Name</label>
                    <input type="text" id="renameDocInput" class="form-input">
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn-ghost" data-close-modal="modalRenameDoc">Cancel</button>
                <button id="btnConfirmRenameDoc" class="btn-primary">Rename</button>
            </div>
        </div>
    </div>

    <!-- 10. Move to Folder Modal -->
    <div id="modalMoveFolder" class="modal-backdrop hidden">
        <div class="modal-card modal-sm">
            <div class="modal-header">
                <h2>Move to Folder</h2>
                <button class="icon-btn modal-close" data-close-modal="modalMoveFolder"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label for="moveFolderSelect">Select Destination</label>
                    <select id="moveFolderSelect" class="form-select"></select>
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn-ghost" data-close-modal="modalMoveFolder">Cancel</button>
                <button id="btnConfirmMoveFolder" class="btn-primary">Move</button>
            </div>
        </div>
    </div>

    <!-- 11. Page Preview Lightbox -->
    <div id="modalLightbox" class="modal-backdrop hidden">
        <div class="lightbox-container">
            <div class="lightbox-header">
                <span id="lightboxCaption">Page 1</span>
                <button class="studio-icon-btn" data-close-modal="modalLightbox"><i data-lucide="x"></i></button>
            </div>
            <div class="lightbox-body">
                <img id="lightboxImage" src="" alt="Page preview">
            </div>
        </div>
    </div>

    <!-- 12. Email Document Modal -->
    <div id="modalEmailDoc" class="modal-backdrop hidden">
        <div class="modal-card modal-md">
            <div class="modal-header">
                <h2>Email Document</h2>
                <button class="icon-btn modal-close" data-close-modal="modalEmailDoc"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label for="emailToInput">Recipient Email (To)</label>
                    <input type="email" id="emailToInput" class="form-input" placeholder="recipient@example.com">
                </div>
                <div class="form-group">
                    <label for="emailSubjectInput">Subject</label>
                    <input type="text" id="emailSubjectInput" class="form-input">
                </div>
                <div class="form-group">
                    <label for="emailBodyInput">Message</label>
                    <textarea id="emailBodyInput" class="ocr-textarea" style="min-height:130px;"></textarea>
                </div>
                <label class="checkbox-row">
                    <input type="checkbox" id="emailAutoDownload" checked>
                    <span id="emailAutoDownloadLabel">Automatically download PDF attachment so you can attach it</span>
                </label>
            </div>
            <div class="modal-footer space-between" style="flex-wrap:wrap;gap:8px;">
                <button id="btnEmailCopy" class="btn-ghost-sm">
                    <i data-lucide="copy"></i>
                    <span>Copy Content</span>
                </button>
                <div class="footer-right-group" style="flex-wrap:wrap;">
                    <button id="btnEmailMailto" class="btn-outline-sm">
                        <i data-lucide="mail"></i>
                        <span>Mail App</span>
                    </button>
                    <button id="btnEmailOutlook" class="btn-outline-sm">
                        <i data-lucide="external-link"></i>
                        <span>Outlook Web</span>
                    </button>
                    <button id="btnEmailGmail" class="btn-primary-sm">
                        <i data-lucide="send"></i>
                        <span>Open in Gmail</span>
                    </button>
                </div>
            </div>
        </div>
    </div>

    <!-- 13. Generic Confirm Modal -->
    <div id="modalConfirm" class="modal-backdrop hidden">
        <div class="modal-card modal-sm">
            <div class="modal-header">
                <h2 id="confirmTitle">Confirm Action</h2>
                <button class="icon-btn modal-close" data-close-modal="modalConfirm"><i data-lucide="x"></i></button>
            </div>
            <div class="modal-body">
                <p id="confirmMessage" class="confirm-msg"></p>
            </div>
            <div class="modal-footer">
                <button class="btn-ghost" data-close-modal="modalConfirm">Cancel</button>
                <button id="btnConfirmOk" class="btn-danger">Confirm</button>
            </div>
        </div>
    </div>

    <!-- Global Toast Stack -->
    <div id="toastStack" class="toast-stack"></div>

    <!-- App Scripts -->
    <script src="assets/js/image-engine.js"></script>
    <script src="assets/js/app.js"></script>
</body>
</html>
