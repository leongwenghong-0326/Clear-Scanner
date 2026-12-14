/**
 * ClearScan Studio — Main Application Controller
 * Connects the custom studio workspace UI, camera capture, 3-pane scan editor,
 * PDF/JPG export, client-side Tesseract OCR, document splitting/merging, and ZIP backup/restore.
 */
(() => {
    'use strict';

    // Configure PDF.js worker
    if (window.pdfjsLib) {
        pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
    }

    const API_URL = 'api.php';
    const PAGES_BASE = 'storage/pages/';

    // ==================== APPLICATION STATE ====================
    const state = {
        folders: [],
        documents: [],
        stats: { documentCount: 0, folderCount: 0, pageCount: 0, storageBytes: 0 },
        activeFolder: 'all', // 'all' | 'unfiled' | folderId
        searchQuery: '',
        sortBy: 'recent',
        viewMode: 'grid', // 'grid' | 'list'
        selectMode: false,
        selectedDocIds: new Set(),
        activeDocId: null,
        theme: localStorage.getItem('clearscan_theme') || 'light',

        // Camera state
        cameraStream: null,
        cameraFacing: 'environment',
        cameraCaptures: [],
        cameraTarget: 'new_doc', // 'new_doc' | 'append_doc' | 'editor_add'

        // Editor state
        editorMode: 'new_doc', // 'new_doc' | 'append_doc' | 'edit_page'
        editorStep: 'crop', // 'crop' | 'filter'
        editorPages: [], // [{ id?, originalDataUrl, croppedCanvas, processedDataUrl, corners, filter, rotation, dirty }]
        editorActiveIdx: 0,
        editorTargetDocId: null,
        editorTargetPageId: null,
        draggingHandleIdx: -1,
        editorCurrentImg: null,

        // PDF Export state
        pdfBlobUrl: null,
        pdfBlob: null,

        // OCR state
        ocrRunning: false,
        ocrDrafts: {}, // pageId -> current displayed/saved text
        ocrRawDrafts: {}, // pageId -> original untranslated OCR text

        // Modal context
        folderModalMode: 'create', // 'create' | 'rename'
        folderModalId: null,
        renameDocId: null,
        moveDocIds: [],
        confirmCallback: null
    };

    const $ = id => document.getElementById(id);

    // ==================== INITIALIZATION ====================
    document.addEventListener('DOMContentLoaded', () => {
        applyTheme(state.theme);
        bindEvents();
        refreshIcons();
        loadLibrary();
    });

    function refreshIcons() {
        if (window.lucide) {
            lucide.createIcons();
        }
    }

    function applyTheme(theme) {
        state.theme = theme;
        document.documentElement.setAttribute('data-theme', theme);
        localStorage.setItem('clearscan_theme', theme);
        const btn = $('btnThemeToggle');
        if (btn) {
            btn.innerHTML = theme === 'dark'
                ? '<i data-lucide="sun"></i>'
                : '<i data-lucide="moon"></i>';
            refreshIcons();
        }
    }

    // ==================== API HELPER ====================
    async function apiCall(action, payload = null, method = 'POST') {
        const url = `${API_URL}?action=${encodeURIComponent(action)}`;
        const opts = { method };
        if (payload instanceof FormData) {
            opts.body = payload;
        } else if (payload !== null && method !== 'GET') {
            opts.headers = { 'Content-Type': 'application/json' };
            opts.body = JSON.stringify(payload);
        }
        const res = await fetch(url, opts);
        const json = await res.json();
        if (!res.ok || !json.success) {
            throw new Error(json.error || `Request failed (${res.status})`);
        }
        return json;
    }

    async function loadLibrary() {
        try {
            const data = await apiCall('init', null, 'GET');
            state.folders = data.folders || [];
            state.documents = data.documents || [];
            state.stats = data.stats || state.stats;
            renderSidebar();
            renderLibrary();
            if (state.activeDocId) {
                const exists = state.documents.find(d => d.id === state.activeDocId);
                if (exists) renderDocumentDetail();
                else closeDocumentDetail();
            }
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    // ==================== EVENT BINDINGS ====================
    function bindEvents() {
        // Mobile sidebar
        $('btnOpenSidebar').addEventListener('click', () => {
            $('sidebar').classList.add('open');
            $('sidebarBackdrop').classList.remove('hidden');
        });
        const closeSidebar = () => {
            $('sidebar').classList.remove('open');
            $('sidebarBackdrop').classList.add('hidden');
        };
        $('btnCloseSidebar').addEventListener('click', closeSidebar);
        $('sidebarBackdrop').addEventListener('click', closeSidebar);

        // Theme toggle
        $('btnThemeToggle').addEventListener('click', () => {
            applyTheme(state.theme === 'dark' ? 'light' : 'dark');
        });

        // Primary actions
        $('btnNavScan').addEventListener('click', () => { closeSidebar(); openCamera('new_doc'); });
        $('btnEmptyScan').addEventListener('click', () => openCamera('new_doc'));
        $('btnNavImport').addEventListener('click', () => { closeSidebar(); triggerImport('new_doc'); });
        $('btnEmptyImport').addEventListener('click', () => triggerImport('new_doc'));

        // Sidebar navigation
        $('navAllDocs').addEventListener('click', () => { setActiveFolder('all'); closeSidebar(); });
        $('navUnfiledDocs').addEventListener('click', () => { setActiveFolder('unfiled'); closeSidebar(); });
        $('btnSidebarNewFolder').addEventListener('click', () => openFolderModal('create'));
        $('btnSubNewFolder').addEventListener('click', () => openFolderModal('create'));
        $('btnNavMerge').addEventListener('click', () => { closeSidebar(); openMergeModal(); });
        $('btnNavBackup').addEventListener('click', () => { closeSidebar(); openModal('modalBackup'); });

        // Search, Sort, View Mode
        $('searchInput').addEventListener('input', e => {
            state.searchQuery = e.target.value.trim();
            $('btnClearSearch').classList.toggle('hidden', !state.searchQuery);
            renderLibrary();
        });
        $('btnClearSearch').addEventListener('click', () => {
            $('searchInput').value = '';
            state.searchQuery = '';
            $('btnClearSearch').classList.add('hidden');
            renderLibrary();
        });
        $('sortSelect').addEventListener('change', e => {
            state.sortBy = e.target.value;
            renderLibrary();
        });
        $('btnViewGrid').addEventListener('click', () => setViewMode('grid'));
        $('btnViewList').addEventListener('click', () => setViewMode('list'));

        // Select multiple mode
        $('btnSelectMode').addEventListener('click', toggleSelectMode);
        $('btnBatchCancel').addEventListener('click', () => setSelectMode(false));
        $('btnBatchSelectAll').addEventListener('click', selectAllFilteredDocs);
        $('btnBatchMerge').addEventListener('click', () => {
            if (state.selectedDocIds.size < 2) {
                showToast('Select at least 2 documents to merge.', 'info');
                return;
            }
            openMergeModal(Array.from(state.selectedDocIds));
        });
        $('btnBatchMove').addEventListener('click', () => {
            if (state.selectedDocIds.size === 0) return;
            openMoveFolderModal(Array.from(state.selectedDocIds));
        });
        $('btnBatchDelete').addEventListener('click', () => {
            if (state.selectedDocIds.size === 0) return;
            const ids = Array.from(state.selectedDocIds);
            showConfirm(
                'Delete Selected Documents',
                `Permanently delete ${ids.length} selected document(s) and all their pages?`,
                async () => {
                    await deleteDocuments(ids);
                    setSelectMode(false);
                }
            );
        });

        // File inputs
        $('globalFileInput').addEventListener('change', async e => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length > 0) await handleImportedFiles(files, 'new_doc');
        });
        $('appendFileInput').addEventListener('change', async e => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length > 0) {
                const mode = $('appendFileInput').dataset.mode || 'append_doc';
                await handleImportedFiles(files, mode);
            }
        });
        $('cameraGalleryInput').addEventListener('change', async e => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length > 0) {
                const target = state.cameraTarget;
                closeCamera();
                await handleImportedFiles(files, target);
            }
        });

        // Document Detail View
        $('btnDetailBack').addEventListener('click', closeDocumentDetail);
        $('btnDetailRename').addEventListener('click', () => {
            const doc = getActiveDoc();
            if (doc) openRenameDocModal(doc.id, doc.name);
        });
        $('btnDetailOcr').addEventListener('click', openOcrModal);
        $('btnDetailPdf').addEventListener('click', openPdfExportModal);
        $('btnDetailJpg').addEventListener('click', openJpgExportModal);
        $('btnDetailQuickCamera').addEventListener('click', () => openCamera('append_doc'));
        $('btnDetailQuickImport').addEventListener('click', () => triggerImport('append_doc'));

        // Detail More Dropdown
        $('btnDetailMore').addEventListener('click', e => {
            e.stopPropagation();
            $('detailMoreMenu').classList.toggle('hidden');
        });
        document.addEventListener('click', () => {
            $('detailMoreMenu').classList.add('hidden');
            document.querySelectorAll('.card-dropdown').forEach(el => el.classList.add('hidden'));
            document.querySelectorAll('.doc-card.menu-open').forEach(el => el.classList.remove('menu-open'));
        });
        $('detailMoreMenu').addEventListener('click', e => {
            const item = e.target.closest('[data-detail-action]');
            if (!item) return;
            $('detailMoreMenu').classList.add('hidden');
            const action = item.dataset.detailAction;
            const doc = getActiveDoc();
            if (!doc) return;
            if (action === 'add_camera') openCamera('append_doc');
            else if (action === 'add_import') triggerImport('append_doc');
            else if (action === 'export_jpg') openJpgExportModal();
            else if (action === 'split') openSplitModal();
            else if (action === 'move') openMoveFolderModal([doc.id]);
            else if (action === 'email') emailDocument(doc);
            else if (action === 'print') printDocumentDirect(doc);
            else if (action === 'delete') {
                showConfirm(
                    'Delete Document',
                    `Are you sure you want to delete "${doc.name}"? This cannot be undone.`,
                    async () => {
                        await deleteDocuments([doc.id]);
                        closeDocumentDetail();
                    }
                );
            }
        });

        // Camera controls
        $('btnCameraCancel').addEventListener('click', closeCamera);
        $('btnCameraSwitch').addEventListener('click', switchCamera);
        $('btnCameraShutter').addEventListener('click', captureCameraFrame);
        $('btnCameraGallery').addEventListener('click', () => $('cameraGalleryInput').click());
        $('btnCameraFallbackImport').addEventListener('click', () => $('cameraGalleryInput').click());
        $('btnCameraNext').addEventListener('click', finishCameraSession);

        // Editor controls
        $('btnEditorCancel').addEventListener('click', closeEditor);
        $('tabEditorCrop').addEventListener('click', () => setEditorStep('crop'));
        $('tabEditorFilter').addEventListener('click', () => applyCropAndGoFilter());
        $('btnEditorSave').addEventListener('click', handleEditorSaveClick);
        $('btnFilterDone').addEventListener('click', handleEditorSaveClick);
        $('btnEditorAddCamera').addEventListener('click', () => openCamera('editor_add'));
        $('btnEditorAddImport').addEventListener('click', () => triggerImport('editor_add'));

        $('btnCropAutoDetect').addEventListener('click', runAutoDetectCurrentPage);
        $('btnCropReset').addEventListener('click', () => {
            const p = state.editorPages[state.editorActiveIdx];
            if (!p) return;
            p.corners = ImageEngine.getDefaultCorners(0.01);
            renderCropOverlay();
        });
        $('btnCropRotateL').addEventListener('click', () => rotateEditorPage(-90));
        $('btnCropRotateR').addEventListener('click', () => rotateEditorPage(90));
        $('btnApplyCrop').addEventListener('click', applyCropAndGoFilter);

        $('btnFilterRotateL').addEventListener('click', () => rotateEditorPage(-90));
        $('btnFilterRotateR').addEventListener('click', () => rotateEditorPage(90));
        $('btnBackToCrop').addEventListener('click', () => setEditorStep('crop'));

        $('filterOptionsList').addEventListener('click', e => {
            const card = e.target.closest('.filter-card');
            if (!card) return;
            selectEditorFilter(card.dataset.filter);
        });

        // Global pointer events for crop handles
        window.addEventListener('pointermove', onCropPointerMove);
        window.addEventListener('pointerup', onCropPointerUp);
        window.addEventListener('resize', () => {
            if (!$('editorOverlay').classList.contains('hidden') && state.editorStep === 'crop') {
                renderCropOverlay();
            }
        });

        // Modal close buttons
        document.querySelectorAll('[data-close-modal]').forEach(btn => {
            btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
        });
        document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
            backdrop.addEventListener('click', e => {
                if (e.target === backdrop) closeModal(backdrop.id);
            });
        });

        // Save Doc Modal
        $('btnConfirmSaveDoc').addEventListener('click', confirmSaveNewDocument);

        // Folder Modal
        $('btnConfirmFolder').addEventListener('click', confirmFolderModal);
        $('folderNameInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') confirmFolderModal();
        });

        // Rename Doc Modal
        $('btnConfirmRenameDoc').addEventListener('click', confirmRenameDoc);
        $('renameDocInput').addEventListener('keydown', e => {
            if (e.key === 'Enter') confirmRenameDoc();
        });

        // Move Folder Modal
        $('btnConfirmMoveFolder').addEventListener('click', confirmMoveFolder);

        // PDF Export Modal
        $('btnPdfRegenerate').addEventListener('click', generatePdfPreview);
        $('pdfPageSizeSelect').addEventListener('change', generatePdfPreview);
        $('btnPdfDownload').addEventListener('click', downloadGeneratedPdf);
        $('btnPdfPrint').addEventListener('click', printGeneratedPdf);
        $('btnPdfShare').addEventListener('click', shareGeneratedPdf);
        $('btnPdfEmail').addEventListener('click', () => {
            const doc = getActiveDoc();
            if (doc) openEmailModal(doc, 'pdf');
        });

        // JPG Export Modal
        $('jpgQualitySlider').addEventListener('input', e => {
            $('jpgQualityValue').textContent = `${e.target.value}%`;
        });
        $('btnJpgToggleAll').addEventListener('click', () => {
            const boxes = Array.from($('jpgPagesChecklist').querySelectorAll('input[type="checkbox"]'));
            const allChecked = boxes.every(b => b.checked);
            boxes.forEach(b => { b.checked = !allChecked; });
        });
        $('btnJpgDownload').addEventListener('click', downloadSelectedJpgs);
        $('btnJpgShare').addEventListener('click', shareSelectedJpgs);
        $('btnJpgEmail').addEventListener('click', () => {
            const doc = getActiveDoc();
            if (doc) openEmailModal(doc, 'jpg');
        });

        // Email Document Modal
        $('btnEmailGmail').addEventListener('click', () => dispatchEmail('gmail'));
        $('btnEmailOutlook').addEventListener('click', () => dispatchEmail('outlook'));
        $('btnEmailMailto').addEventListener('click', () => dispatchEmail('mailto'));
        $('btnEmailCopy').addEventListener('click', copyEmailContent);

        // OCR Modal
        $('ocrPageSelect').addEventListener('change', onOcrPageChange);
        $('btnOcrRecognize').addEventListener('click', () => runOcr(false));
        $('btnOcrAll').addEventListener('click', () => runOcr(true));
        $('ocrLangSelect').addEventListener('change', () => {
            if ($('ocrAutoTranslate').checked && ($('ocrResultTextarea').value || '').trim().length > 0) {
                translateCurrentOcrText();
            }
        });
        $('ocrAutoTranslate').addEventListener('change', () => {
            const pageId = $('ocrPageSelect').value;
            if (!$('ocrAutoTranslate').checked) {
                if (state.ocrRawDrafts[pageId] !== undefined) {
                    $('ocrResultTextarea').value = state.ocrRawDrafts[pageId];
                    state.ocrDrafts[pageId] = state.ocrRawDrafts[pageId];
                }
            } else if (($('ocrResultTextarea').value || '').trim().length > 0) {
                translateCurrentOcrText();
            }
        });
        $('btnOcrCopy').addEventListener('click', copyOcrText);
        $('btnOcrSave').addEventListener('click', saveOcrToServer);
        $('btnOcrDownloadTxt').addEventListener('click', downloadOcrTxt);

        // Split Modal
        $('btnConfirmSplit').addEventListener('click', confirmSplitDocument);

        // Merge Modal
        $('btnConfirmMerge').addEventListener('click', confirmMergeDocuments);

        // Backup & Restore Modal
        $('btnDownloadBackup').addEventListener('click', () => {
            window.location.href = `${API_URL}?action=backup`;
            showToast('Downloading backup archive...', 'info');
        });
        $('btnRestoreBackup').addEventListener('click', restoreBackupArchive);

        // Generic Confirm Modal
        $('btnConfirmOk').addEventListener('click', async () => {
            const cb = state.confirmCallback;
            closeModal('modalConfirm');
            if (cb) await cb();
        });
    }

    // ==================== SIDEBAR & LIBRARY RENDERING ====================
    function renderSidebar() {
        const total = state.documents.length;
        const unfiled = state.documents.filter(d => !d.folderId).length;
        $('badgeAllCount').textContent = total;
        $('badgeUnfiledCount').textContent = unfiled;

        $('navAllDocs').classList.toggle('active', state.activeFolder === 'all');
        $('navUnfiledDocs').classList.toggle('active', state.activeFolder === 'unfiled');

        const list = $('sidebarFolderList');
        if (state.folders.length === 0) {
            list.innerHTML = '<div class="folder-empty-hint">No folders yet</div>';
        } else {
            list.innerHTML = state.folders.map(f => {
                const count = state.documents.filter(d => d.folderId === f.id).length;
                const active = state.activeFolder === f.id ? 'active' : '';
                return `
                    <div class="folder-row ${active}">
                        <button class="nav-item ${active}" data-open-folder="${escapeAttr(f.id)}">
                            <i data-lucide="folder"></i>
                            <span class="nav-item-text">${escapeHtml(f.name)}</span>
                            <span class="nav-count">${count}</span>
                        </button>
                        <div class="folder-row-actions">
                            <button class="folder-mini-btn" data-rename-folder="${escapeAttr(f.id)}" title="Rename folder">
                                <i data-lucide="pencil"></i>
                            </button>
                            <button class="folder-mini-btn danger" data-delete-folder="${escapeAttr(f.id)}" title="Delete folder">
                                <i data-lucide="trash-2"></i>
                            </button>
                        </div>
                    </div>
                `;
            }).join('');

            list.querySelectorAll('[data-open-folder]').forEach(btn => {
                btn.addEventListener('click', () => {
                    setActiveFolder(btn.dataset.openFolder);
                    $('sidebar').classList.remove('open');
                    $('sidebarBackdrop').classList.add('hidden');
                });
            });
            list.querySelectorAll('[data-rename-folder]').forEach(btn => {
                btn.addEventListener('click', e => {
                    e.stopPropagation();
                    const f = state.folders.find(x => x.id === btn.dataset.renameFolder);
                    if (f) openFolderModal('rename', f.id, f.name);
                });
            });
            list.querySelectorAll('[data-delete-folder]').forEach(btn => {
                btn.addEventListener('click', e => {
                    e.stopPropagation();
                    const f = state.folders.find(x => x.id === btn.dataset.deleteFolder);
                    if (!f) return;
                    showConfirm(
                        'Delete Folder',
                        `Delete folder "${f.name}"? Documents inside will be moved to Unfiled.`,
                        async () => {
                            await apiCall('delete_folder', { id: f.id });
                            if (state.activeFolder === f.id) state.activeFolder = 'all';
                            await loadLibrary();
                            showToast('Folder deleted.', 'success');
                        }
                    );
                });
            });
        }

        // Storage stats
        $('storageSizeText').textContent = formatBytes(state.stats.storageBytes || 0);
        $('storageDocPages').textContent = `${state.stats.documentCount || 0} docs · ${state.stats.pageCount || 0} pages`;
        refreshIcons();
    }

    function setActiveFolder(folderKey) {
        state.activeFolder = folderKey;
        if (state.activeDocId) closeDocumentDetail();
        renderSidebar();
        renderLibrary();
    }

    function setViewMode(mode) {
        state.viewMode = mode;
        $('btnViewGrid').classList.toggle('active', mode === 'grid');
        $('btnViewList').classList.toggle('active', mode === 'list');
        renderLibrary();
    }

    function getFilteredDocuments() {
        let docs = [...state.documents];
        if (state.activeFolder === 'unfiled') {
            docs = docs.filter(d => !d.folderId);
        } else if (state.activeFolder !== 'all') {
            docs = docs.filter(d => d.folderId === state.activeFolder);
        }

        if (state.searchQuery) {
            const q = state.searchQuery.toLowerCase();
            docs = docs.filter(d => {
                if (d.name.toLowerCase().includes(q)) return true;
                return (d.pages || []).some(p => (p.ocrText || '').toLowerCase().includes(q));
            });
        }

        docs.sort((a, b) => {
            if (state.sortBy === 'recent') return new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt);
            if (state.sortBy === 'oldest') return new Date(a.createdAt) - new Date(b.createdAt);
            if (state.sortBy === 'name_asc') return a.name.localeCompare(b.name);
            if (state.sortBy === 'name_desc') return b.name.localeCompare(a.name);
            if (state.sortBy === 'pages_desc') return (b.pages?.length || 0) - (a.pages?.length || 0);
            return 0;
        });

        return docs;
    }

    function renderLibrary() {
        const docs = getFilteredDocuments();

        // Update subheader title
        let title = 'All Documents';
        if (state.activeFolder === 'unfiled') {
            title = 'Unfiled Documents';
        } else if (state.activeFolder !== 'all') {
            const f = state.folders.find(x => x.id === state.activeFolder);
            title = f ? f.name : 'Folder';
        }
        $('currentViewTitle').textContent = title;
        $('currentViewCount').textContent = `${docs.length} ${docs.length === 1 ? 'document' : 'documents'}`;

        const container = $('documentsContainer');
        const empty = $('emptyState');

        if (docs.length === 0) {
            container.innerHTML = '';
            empty.classList.remove('hidden');
            if (state.searchQuery) {
                empty.querySelector('h2').textContent = 'No Matching Documents';
                empty.querySelector('p').textContent = `No documents or OCR text matched "${state.searchQuery}".`;
            } else {
                empty.querySelector('h2').textContent = 'Your Workspace Is Ready';
                empty.querySelector('p').textContent = 'Capture a paper document using your camera or import existing images and PDFs to enhance, OCR, and organize.';
            }
            refreshIcons();
            return;
        }

        empty.classList.add('hidden');
        container.className = state.viewMode === 'grid' ? 'documents-grid' : 'documents-list';

        const folderNameMap = Object.fromEntries(state.folders.map(f => [f.id, f.name]));

        if (state.viewMode === 'grid') {
            container.innerHTML = docs.map(doc => {
                const firstPage = doc.pages?.[0];
                const thumbUrl = firstPage ? `${PAGES_BASE}${firstPage.processedFile}` : '';
                const pageCount = doc.pages?.length || 0;
                const hasOcr = (doc.pages || []).some(p => (p.ocrText || '').trim().length > 0);
                const folderName = doc.folderId ? folderNameMap[doc.folderId] : '';
                const isSelected = state.selectedDocIds.has(doc.id);

                return `
                    <article class="doc-card ${isSelected ? 'selected' : ''}" data-doc-id="${escapeAttr(doc.id)}">
                        ${state.selectMode ? `<div class="doc-select-check"><i data-lucide="check"></i></div>` : ''}
                        <div class="doc-thumb-wrap">
                            ${thumbUrl ? `<img src="${escapeAttr(thumbUrl)}" alt="${escapeAttr(doc.name)}" loading="lazy">` : ''}
                            <div class="doc-badges">
                                ${hasOcr ? '<span class="doc-ocr-pill">OCR</span>' : ''}
                                <span class="doc-page-pill">${pageCount} ${pageCount === 1 ? 'pg' : 'pgs'}</span>
                            </div>
                        </div>
                        <div class="doc-card-footer">
                            <div class="doc-card-info">
                                <div class="doc-card-title" title="${escapeAttr(doc.name)}">${escapeHtml(doc.name)}</div>
                                <div class="doc-card-meta">
                                    <span>${formatDate(doc.createdAt)}</span>
                                    ${folderName ? `<span class="folder-tag">${escapeHtml(folderName)}</span>` : ''}
                                </div>
                            </div>
                            <div class="dropdown-wrap">
                                <button class="icon-btn card-menu-btn" data-menu-doc="${escapeAttr(doc.id)}" title="Options">
                                    <i data-lucide="more-vertical"></i>
                                </button>
                                <div class="dropdown-menu card-dropdown hidden" id="cardMenu_${escapeAttr(doc.id)}">
                                    <button class="dropdown-item" data-card-action="open" data-id="${escapeAttr(doc.id)}"><i data-lucide="eye"></i><span>Open</span></button>
                                    <button class="dropdown-item" data-card-action="rename" data-id="${escapeAttr(doc.id)}"><i data-lucide="pencil"></i><span>Rename</span></button>
                                    <button class="dropdown-item" data-card-action="move" data-id="${escapeAttr(doc.id)}"><i data-lucide="folder-input"></i><span>Move to Folder</span></button>
                                    <button class="dropdown-item" data-card-action="pdf" data-id="${escapeAttr(doc.id)}"><i data-lucide="file-text"></i><span>Export PDF</span></button>
                                    <div class="dropdown-divider"></div>
                                    <button class="dropdown-item danger" data-card-action="delete" data-id="${escapeAttr(doc.id)}"><i data-lucide="trash-2"></i><span>Delete</span></button>
                                </div>
                            </div>
                        </div>
                    </article>
                `;
            }).join('');
        } else {
            container.innerHTML = docs.map(doc => {
                const firstPage = doc.pages?.[0];
                const thumbUrl = firstPage ? `${PAGES_BASE}${firstPage.processedFile}` : '';
                const pageCount = doc.pages?.length || 0;
                const folderName = doc.folderId ? folderNameMap[doc.folderId] : '';
                const isSelected = state.selectedDocIds.has(doc.id);

                return `
                    <div class="doc-list-row ${isSelected ? 'selected' : ''}" data-doc-id="${escapeAttr(doc.id)}">
                        ${state.selectMode ? `<input type="checkbox" ${isSelected ? 'checked' : ''} style="accent-color:var(--accent);width:17px;height:17px;pointer-events:none;">` : ''}
                        <img class="doc-list-thumb" src="${escapeAttr(thumbUrl)}" alt="">
                        <div class="doc-list-main">
                            <div class="doc-card-title">${escapeHtml(doc.name)}</div>
                            <div class="doc-card-meta">
                                <span>${pageCount} ${pageCount === 1 ? 'page' : 'pages'}</span>
                                <span>·</span>
                                <span>${formatDate(doc.createdAt)}</span>
                                ${folderName ? `<span class="folder-tag">${escapeHtml(folderName)}</span>` : ''}
                            </div>
                        </div>
                        <div class="doc-list-actions">
                            <button class="icon-btn" data-card-action="pdf" data-id="${escapeAttr(doc.id)}" title="Export PDF"><i data-lucide="file-text"></i></button>
                            <button class="icon-btn" data-card-action="rename" data-id="${escapeAttr(doc.id)}" title="Rename"><i data-lucide="pencil"></i></button>
                            <button class="icon-btn" data-card-action="delete" data-id="${escapeAttr(doc.id)}" title="Delete"><i data-lucide="trash-2"></i></button>
                        </div>
                    </div>
                `;
            }).join('');
        }

        // Bind card clicks
        container.querySelectorAll('[data-doc-id]').forEach(el => {
            el.addEventListener('click', e => {
                if (e.target.closest('.dropdown-wrap') || e.target.closest('[data-card-action]')) return;
                const docId = el.dataset.docId;
                if (state.selectMode) {
                    toggleDocSelection(docId);
                } else {
                    openDocumentDetail(docId);
                }
            });
        });

        container.querySelectorAll('.card-menu-btn').forEach(btn => {
            btn.addEventListener('click', e => {
                e.stopPropagation();
                const menu = $(`cardMenu_${btn.dataset.menuDoc}`);
                const card = btn.closest('.doc-card');
                const wasHidden = menu.classList.contains('hidden');
                document.querySelectorAll('.card-dropdown').forEach(m => m.classList.add('hidden'));
                document.querySelectorAll('.doc-card.menu-open').forEach(c => c.classList.remove('menu-open'));
                if (wasHidden) {
                    menu.classList.remove('hidden');
                    if (card) card.classList.add('menu-open');
                }
            });
        });

        container.querySelectorAll('[data-card-action]').forEach(btn => {
            btn.addEventListener('click', e => {
                e.stopPropagation();
                document.querySelectorAll('.card-dropdown').forEach(m => m.classList.add('hidden'));
                document.querySelectorAll('.doc-card.menu-open').forEach(c => c.classList.remove('menu-open'));
                const action = btn.dataset.cardAction;
                const doc = state.documents.find(d => d.id === btn.dataset.id);
                if (!doc) return;
                if (action === 'open') openDocumentDetail(doc.id);
                else if (action === 'rename') openRenameDocModal(doc.id, doc.name);
                else if (action === 'move') openMoveFolderModal([doc.id]);
                else if (action === 'pdf') {
                    state.activeDocId = doc.id;
                    openPdfExportModal();
                } else if (action === 'delete') {
                    showConfirm(
                        'Delete Document',
                        `Delete "${doc.name}" permanently?`,
                        () => deleteDocuments([doc.id])
                    );
                }
            });
        });

        refreshIcons();
    }

    // ==================== MULTI-SELECT MODE ====================
    function toggleSelectMode() {
        setSelectMode(!state.selectMode);
    }

    function setSelectMode(enabled) {
        state.selectMode = enabled;
        state.selectedDocIds.clear();
        $('btnSelectMode').classList.toggle('active', enabled);
        $('batchActionBar').classList.toggle('hidden', !enabled);
        updateBatchCount();
        renderLibrary();
    }

    function toggleDocSelection(docId) {
        if (state.selectedDocIds.has(docId)) state.selectedDocIds.delete(docId);
        else state.selectedDocIds.add(docId);
        updateBatchCount();
        renderLibrary();
    }

    function selectAllFilteredDocs() {
        const docs = getFilteredDocuments();
        if (state.selectedDocIds.size === docs.length) {
            state.selectedDocIds.clear();
        } else {
            docs.forEach(d => state.selectedDocIds.add(d.id));
        }
        updateBatchCount();
        renderLibrary();
    }

    function updateBatchCount() {
        $('batchCountLabel').textContent = `${state.selectedDocIds.size} selected`;
    }

    async function deleteDocuments(ids) {
        try {
            await apiCall('delete_documents', { ids });
            await loadLibrary();
            showToast(`Deleted ${ids.length} document(s).`, 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    // ==================== DOCUMENT DETAIL VIEW ====================
    function getActiveDoc() {
        return state.documents.find(d => d.id === state.activeDocId) || null;
    }

    function openDocumentDetail(docId) {
        state.activeDocId = docId;
        $('viewLibrary').classList.add('hidden');
        $('viewDetail').classList.remove('hidden');
        renderDocumentDetail();
    }

    function closeDocumentDetail() {
        state.activeDocId = null;
        $('viewDetail').classList.add('hidden');
        $('viewLibrary').classList.remove('hidden');
        renderLibrary();
    }

    function renderDocumentDetail() {
        const doc = getActiveDoc();
        if (!doc) return;

        $('detailDocTitle').textContent = doc.name;
        const n = doc.pages?.length || 0;
        $('detailDocMeta').textContent = `${n} ${n === 1 ? 'page' : 'pages'} · ${formatDate(doc.updatedAt || doc.createdAt)}`;

        const grid = $('detailPagesGrid');
        grid.innerHTML = (doc.pages || []).map((page, idx) => {
            const imgUrl = `${PAGES_BASE}${page.processedFile}`;
            return `
                <div class="page-card" data-page-id="${escapeAttr(page.id)}">
                    <div class="page-preview-area" data-preview-page="${idx}">
                        <span class="page-num-badge">${idx + 1}</span>
                        <span class="page-filter-badge">${escapeHtml(page.filter || 'clear')}</span>
                        <img src="${escapeAttr(imgUrl)}" alt="Page ${idx + 1}">
                    </div>
                    <div class="page-card-controls">
                        <div class="page-ctrl-group">
                            <button class="page-ctrl-btn" data-move-page="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="Move left">
                                <i data-lucide="arrow-left"></i>
                            </button>
                            <button class="page-ctrl-btn" data-move-page="${idx}" data-dir="1" ${idx === n - 1 ? 'disabled' : ''} title="Move right">
                                <i data-lucide="arrow-right"></i>
                            </button>
                        </div>
                        <div class="page-ctrl-group">
                            <button class="page-ctrl-btn" data-edit-page="${escapeAttr(page.id)}" title="Crop & filter page">
                                <i data-lucide="sliders-horizontal"></i>
                            </button>
                            <button class="page-ctrl-btn danger" data-delete-page="${escapeAttr(page.id)}" title="Delete page">
                                <i data-lucide="trash-2"></i>
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        grid.querySelectorAll('[data-preview-page]').forEach(el => {
            el.addEventListener('click', () => {
                const idx = Number(el.dataset.previewPage);
                const p = doc.pages[idx];
                if (!p) return;
                $('lightboxCaption').textContent = `${doc.name} — Page ${idx + 1} of ${doc.pages.length}`;
                $('lightboxImage').src = `${PAGES_BASE}${p.processedFile}`;
                openModal('modalLightbox');
            });
        });

        grid.querySelectorAll('[data-move-page]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const idx = Number(btn.dataset.movePage);
                const dir = Number(btn.dataset.dir);
                const target = idx + dir;
                if (target < 0 || target >= doc.pages.length) return;
                const ids = doc.pages.map(p => p.id);
                [ids[idx], ids[target]] = [ids[target], ids[idx]];
                try {
                    const res = await apiCall('reorder_pages', { documentId: doc.id, pageIds: ids });
                    updateLocalDocument(res.document);
                    renderDocumentDetail();
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });

        grid.querySelectorAll('[data-edit-page]').forEach(btn => {
            btn.addEventListener('click', () => openExistingPageEditor(doc, btn.dataset.editPage));
        });

        grid.querySelectorAll('[data-delete-page]').forEach(btn => {
            btn.addEventListener('click', () => {
                const pageId = btn.dataset.deletePage;
                const isLast = doc.pages.length === 1;
                showConfirm(
                    'Delete Page',
                    isLast
                        ? 'This is the last page. Deleting it will also delete the document. Continue?'
                        : 'Remove this page from the document?',
                    async () => {
                        try {
                            const res = await apiCall('delete_page', { documentId: doc.id, pageId });
                            await loadLibrary();
                            if (res.documentDeleted) {
                                closeDocumentDetail();
                                showToast('Document deleted.', 'info');
                            } else {
                                renderDocumentDetail();
                                showToast('Page removed.', 'success');
                            }
                        } catch (err) {
                            showToast(err.message, 'error');
                        }
                    }
                );
            });
        });

        refreshIcons();
    }

    function updateLocalDocument(updatedDoc) {
        const idx = state.documents.findIndex(d => d.id === updatedDoc.id);
        if (idx !== -1) state.documents[idx] = updatedDoc;
    }

    // ==================== CAMERA CAPTURE ====================
    async function openCamera(target = 'new_doc') {
        state.cameraTarget = target;
        state.cameraCaptures = [];
        $('cameraCaptureCount').textContent = '0';
        $('btnCameraNext').disabled = true;
        $('cameraErrorBanner').classList.add('hidden');
        $('cameraOverlay').classList.remove('hidden');
        refreshIcons();
        await startCameraStream();
    }

    async function startCameraStream() {
        stopCameraStream();
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            showCameraError('Camera API Not Supported', 'Your browser context does not expose camera access. Use Gallery import instead.');
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: state.cameraFacing, width: { ideal: 1920 }, height: { ideal: 1080 } },
                audio: false
            });
            state.cameraStream = stream;
            $('cameraVideo').srcObject = stream;
            $('cameraErrorBanner').classList.add('hidden');
        } catch (err) {
            showCameraError('Camera Permission Needed', err.message || 'Unable to access webcam. You can import images from your gallery.');
        }
    }

    function showCameraError(title, msg) {
        $('cameraErrorTitle').textContent = title;
        $('cameraErrorMsg').textContent = msg;
        $('cameraErrorBanner').classList.remove('hidden');
    }

    function stopCameraStream() {
        if (state.cameraStream) {
            state.cameraStream.getTracks().forEach(t => t.stop());
            state.cameraStream = null;
        }
        $('cameraVideo').srcObject = null;
    }

    async function switchCamera() {
        state.cameraFacing = state.cameraFacing === 'environment' ? 'user' : 'environment';
        await startCameraStream();
    }

    function captureCameraFrame() {
        const video = $('cameraVideo');
        if (!video.videoWidth || !video.videoHeight) {
            showToast('Camera feed is not ready.', 'error');
            return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        state.cameraCaptures.push(dataUrl);
        $('cameraCaptureCount').textContent = state.cameraCaptures.length;
        $('btnCameraNext').disabled = false;
        showToast(`Captured page ${state.cameraCaptures.length}`, 'success');
    }

    function closeCamera() {
        stopCameraStream();
        $('cameraOverlay').classList.add('hidden');
    }

    async function finishCameraSession() {
        const captures = [...state.cameraCaptures];
        const target = state.cameraTarget;
        closeCamera();
        if (captures.length === 0) return;

        if (target === 'editor_add') {
            for (const url of captures) {
                const pageObj = await buildEditorPageFromDataUrl(url);
                state.editorPages.push(pageObj);
            }
            state.editorActiveIdx = state.editorPages.length - 1;
            renderEditorFilmstrip();
            await loadCurrentEditorPage();
        } else {
            await startEditorWithDataUrls(captures, target);
        }
    }

    // ==================== IMPORT IMAGES & PDF ====================
    function triggerImport(mode = 'new_doc') {
        if (mode === 'new_doc') {
            $('globalFileInput').click();
        } else {
            $('appendFileInput').dataset.mode = mode;
            $('appendFileInput').click();
        }
    }

    async function handleImportedFiles(files, targetMode) {
        showToast('Loading imported file(s)...', 'info');
        const dataUrls = [];

        for (const file of files) {
            if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
                try {
                    const pdfImages = await renderPdfFileToImages(file);
                    dataUrls.push(...pdfImages);
                } catch (err) {
                    showToast(`PDF import failed: ${err.message}`, 'error');
                }
            } else if (file.type.startsWith('image/')) {
                const url = await readFileAsDataUrl(file);
                dataUrls.push(url);
            }
        }

        if (dataUrls.length === 0) {
            showToast('No supported images or PDF pages found.', 'error');
            return;
        }

        if (targetMode === 'editor_add') {
            for (const url of dataUrls) {
                state.editorPages.push(await buildEditorPageFromDataUrl(url));
            }
            state.editorActiveIdx = state.editorPages.length - 1;
            renderEditorFilmstrip();
            await loadCurrentEditorPage();
        } else {
            await startEditorWithDataUrls(dataUrls, targetMode);
        }
    }

    function readFileAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Failed to read file.'));
            reader.readAsDataURL(file);
        });
    }

    async function renderPdfFileToImages(file) {
        if (!window.pdfjsLib) throw new Error('PDF.js engine not loaded.');
        const buf = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
        const urls = [];
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const viewport = page.getViewport({ scale: 2.0 });
            const canvas = document.createElement('canvas');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            urls.push(canvas.toDataURL('image/jpeg', 0.92));
        }
        return urls;
    }

    // ==================== 3-PANE SCAN EDITOR STUDIO ====================
    async function buildEditorPageFromDataUrl(dataUrl) {
        const img = await ImageEngine.loadImage(dataUrl);
        const corners = ImageEngine.autoDetectCorners(img);
        return {
            originalDataUrl: dataUrl,
            croppedCanvas: null,
            processedDataUrl: dataUrl,
            corners,
            filter: 'clear',
            rotation: 0,
            cropped: false
        };
    }

    async function startEditorWithDataUrls(dataUrls, mode = 'new_doc') {
        state.editorMode = mode;
        state.editorTargetDocId = mode === 'append_doc' ? state.activeDocId : null;
        state.editorTargetPageId = null;
        state.editorStep = 'crop';
        state.editorPages = [];

        $('editorOverlay').classList.remove('hidden');
        setEditorProcessing(true);

        try {
            for (const url of dataUrls) {
                state.editorPages.push(await buildEditorPageFromDataUrl(url));
            }
            state.editorActiveIdx = 0;
            $('btnEditorSaveLabel').textContent = mode === 'append_doc' ? 'Add Page(s)' : 'Save Document';
            renderEditorFilmstrip();
            setEditorStep('crop');
        } catch (err) {
            showToast(err.message, 'error');
            closeEditor();
        } finally {
            setEditorProcessing(false);
        }
    }

    async function openExistingPageEditor(doc, pageId) {
        const page = doc.pages.find(p => p.id === pageId);
        if (!page) return;

        state.editorMode = 'edit_page';
        state.editorTargetDocId = doc.id;
        state.editorTargetPageId = page.id;
        state.editorStep = 'crop';

        $('editorOverlay').classList.remove('hidden');
        setEditorProcessing(true);

        try {
            const origUrl = `${PAGES_BASE}${page.originalFile}`;
            const img = await ImageEngine.loadImage(origUrl);
            const canvas = ImageEngine.imageToCanvas(img, 2000);
            const origDataUrl = canvas.toDataURL('image/jpeg', 0.92);
            const corners = (Array.isArray(page.corners) && page.corners.length === 4)
                ? page.corners
                : ImageEngine.autoDetectCorners(img);

            state.editorPages = [{
                id: page.id,
                originalDataUrl: origDataUrl,
                croppedCanvas: null,
                processedDataUrl: `${PAGES_BASE}${page.processedFile}`,
                corners,
                filter: page.filter || 'clear',
                rotation: page.rotation || 0,
                cropped: false
            }];
            state.editorActiveIdx = 0;
            $('btnEditorSaveLabel').textContent = 'Update Page';
            renderEditorFilmstrip();
            setEditorStep('crop');
        } catch (err) {
            showToast(err.message, 'error');
            closeEditor();
        } finally {
            setEditorProcessing(false);
        }
    }

    function closeEditor() {
        $('editorOverlay').classList.add('hidden');
        $('magnifierLoupe').classList.add('hidden');
        state.editorPages = [];
        state.editorCurrentImg = null;
    }

    function setEditorProcessing(flag) {
        $('editorProcessing').classList.toggle('hidden', !flag);
    }

    function renderEditorFilmstrip() {
        const list = $('editorThumbList');
        const showAdd = state.editorMode !== 'edit_page';
        $('btnEditorAddCamera').classList.toggle('hidden', !showAdd);
        $('btnEditorAddImport').classList.toggle('hidden', !showAdd);

        list.innerHTML = state.editorPages.map((p, idx) => `
            <div class="filmstrip-item ${idx === state.editorActiveIdx ? 'active' : ''}" data-thumb-idx="${idx}">
                <img src="${p.processedDataUrl || p.originalDataUrl}" alt="Page ${idx + 1}">
                <span class="filmstrip-num">${idx + 1}</span>
                ${state.editorPages.length > 1 && showAdd ? `<button class="filmstrip-del" data-del-thumb="${idx}" title="Remove">&times;</button>` : ''}
            </div>
        `).join('');

        list.querySelectorAll('[data-thumb-idx]').forEach(el => {
            el.addEventListener('click', async e => {
                if (e.target.closest('[data-del-thumb]')) return;
                state.editorActiveIdx = Number(el.dataset.thumbIdx);
                renderEditorFilmstrip();
                await loadCurrentEditorPage();
            });
        });

        list.querySelectorAll('[data-del-thumb]').forEach(btn => {
            btn.addEventListener('click', async e => {
                e.stopPropagation();
                const idx = Number(btn.dataset.delThumb);
                state.editorPages.splice(idx, 1);
                if (state.editorActiveIdx >= state.editorPages.length) {
                    state.editorActiveIdx = Math.max(0, state.editorPages.length - 1);
                }
                renderEditorFilmstrip();
                await loadCurrentEditorPage();
            });
        });
    }

    function setEditorStep(step) {
        state.editorStep = step;
        $('tabEditorCrop').classList.toggle('active', step === 'crop');
        $('tabEditorFilter').classList.toggle('active', step === 'filter');
        $('inspectorCropPanel').classList.toggle('hidden', step !== 'crop');
        $('inspectorFilterPanel').classList.toggle('hidden', step !== 'filter');
        $('cropOverlaySvg').classList.toggle('hidden', step !== 'crop');
        $('cropHandlesLayer').classList.toggle('hidden', step !== 'crop');
        $('magnifierLoupe').classList.add('hidden');
        loadCurrentEditorPage();
    }

    async function loadCurrentEditorPage() {
        const page = state.editorPages[state.editorActiveIdx];
        if (!page) return;

        const canvas = $('editorCanvas');
        const ctx = canvas.getContext('2d');

        if (state.editorStep === 'crop') {
            const img = await ImageEngine.loadImage(page.originalDataUrl);
            state.editorCurrentImg = img;
            const c = ImageEngine.imageToCanvas(img, 1400);
            canvas.width = c.width;
            canvas.height = c.height;
            ctx.drawImage(c, 0, 0);
            renderCropOverlay();
        } else {
            if (!page.croppedCanvas) {
                const img = await ImageEngine.loadImage(page.originalDataUrl);
                page.croppedCanvas = ImageEngine.perspectiveWarp(img, page.corners);
                page.cropped = true;
            }
            await renderFilteredCanvas(page);
        }

        // Highlight active filter card
        document.querySelectorAll('#filterOptionsList .filter-card').forEach(card => {
            card.classList.toggle('active', card.dataset.filter === page.filter);
        });
    }

    async function runAutoDetectCurrentPage() {
        const page = state.editorPages[state.editorActiveIdx];
        if (!page) return;
        setEditorProcessing(true);
        await tick();
        try {
            const img = await ImageEngine.loadImage(page.originalDataUrl);
            page.corners = ImageEngine.autoDetectCorners(img);
            renderCropOverlay();
            showToast('Document corners auto-detected.', 'info');
        } finally {
            setEditorProcessing(false);
        }
    }

    async function rotateEditorPage(deltaDeg) {
        const page = state.editorPages[state.editorActiveIdx];
        if (!page) return;
        setEditorProcessing(true);
        await tick();
        try {
            page.originalDataUrl = await ImageEngine.rotateDataUrl(page.originalDataUrl, deltaDeg);
            page.rotation = ((page.rotation || 0) + deltaDeg + 360) % 360;
            // Rotate normalized corners accordingly
            if (deltaDeg === 90) {
                page.corners = page.corners.map(c => ({ x: 1 - c.y, y: c.x }));
                page.corners = [page.corners[3], page.corners[0], page.corners[1], page.corners[2]];
            } else if (deltaDeg === -90) {
                page.corners = page.corners.map(c => ({ x: c.y, y: 1 - c.x }));
                page.corners = [page.corners[1], page.corners[2], page.corners[3], page.corners[0]];
            }
            page.croppedCanvas = null;
            if (state.editorStep === 'filter') {
                const img = await ImageEngine.loadImage(page.originalDataUrl);
                page.croppedCanvas = ImageEngine.perspectiveWarp(img, page.corners);
                page.cropped = true;
            }
            await loadCurrentEditorPage();
            renderEditorFilmstrip();
        } finally {
            setEditorProcessing(false);
        }
    }

    async function applyCropAndGoFilter() {
        const page = state.editorPages[state.editorActiveIdx];
        if (!page) return;
        setEditorProcessing(true);
        await tick();
        try {
            const img = await ImageEngine.loadImage(page.originalDataUrl);
            page.croppedCanvas = ImageEngine.perspectiveWarp(img, page.corners);
            page.cropped = true;
            state.editorStep = 'filter';
            $('tabEditorCrop').classList.remove('active');
            $('tabEditorFilter').classList.add('active');
            $('inspectorCropPanel').classList.add('hidden');
            $('inspectorFilterPanel').classList.remove('hidden');
            $('cropOverlaySvg').classList.add('hidden');
            $('cropHandlesLayer').classList.add('hidden');
            $('magnifierLoupe').classList.add('hidden');
            await renderFilteredCanvas(page);
            renderEditorFilmstrip();
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            setEditorProcessing(false);
        }
    }

    async function selectEditorFilter(filterName) {
        const page = state.editorPages[state.editorActiveIdx];
        if (!page) return;
        page.filter = filterName;
        document.querySelectorAll('#filterOptionsList .filter-card').forEach(card => {
            card.classList.toggle('active', card.dataset.filter === filterName);
        });
        setEditorProcessing(true);
        await tick();
        try {
            await renderFilteredCanvas(page);
            renderEditorFilmstrip();
        } finally {
            setEditorProcessing(false);
        }
    }

    async function renderFilteredCanvas(page) {
        if (!page.croppedCanvas) {
            const img = await ImageEngine.loadImage(page.originalDataUrl);
            page.croppedCanvas = ImageEngine.perspectiveWarp(img, page.corners);
            page.cropped = true;
        }
        const filtered = ImageEngine.applyFilter(page.croppedCanvas, page.filter);
        const canvas = $('editorCanvas');
        canvas.width = filtered.width;
        canvas.height = filtered.height;
        canvas.getContext('2d').drawImage(filtered, 0, 0);
        page.processedDataUrl = filtered.toDataURL('image/jpeg', 0.9);
    }

    // ==================== INTERACTIVE CROP HANDLES + MAGNIFIER LOUPE ====================
    function renderCropOverlay() {
        const page = state.editorPages[state.editorActiveIdx];
        if (!page || state.editorStep !== 'crop') return;

        const canvas = $('editorCanvas');
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;

        const pts = page.corners.map(c => ({
            x: c.x * rect.width,
            y: c.y * rect.height
        }));

        const svg = $('cropOverlaySvg');
        svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
        const polyPoints = pts.map(p => `${p.x},${p.y}`).join(' ');
        svg.innerHTML = `
            <defs>
                <mask id="cropDimMask">
                    <rect width="100%" height="100%" fill="white"/>
                    <polygon points="${polyPoints}" fill="black"/>
                </mask>
            </defs>
            <rect width="100%" height="100%" fill="rgba(2, 6, 23, 0.52)" mask="url(#cropDimMask)"/>
            <polygon points="${polyPoints}" fill="rgba(20, 184, 166, 0.08)" stroke="#2dd4bf" stroke-width="2.5"/>
        `;

        const layer = $('cropHandlesLayer');
        if (layer.children.length !== 4) {
            layer.innerHTML = '';
            for (let i = 0; i < 4; i++) {
                const handle = document.createElement('div');
                handle.className = 'crop-handle';
                handle.dataset.handleIdx = String(i);
                handle.addEventListener('pointerdown', e => {
                    e.preventDefault();
                    state.draggingHandleIdx = i;
                    handle.classList.add('dragging');
                    updateLoupe(pts[i].x, pts[i].y, page.corners[i]);
                });
                layer.appendChild(handle);
            }
        }

        for (let i = 0; i < 4; i++) {
            const h = layer.children[i];
            h.style.left = `${pts[i].x}px`;
            h.style.top = `${pts[i].y}px`;
        }
    }

    function onCropPointerMove(e) {
        if (state.draggingHandleIdx < 0) return;
        const page = state.editorPages[state.editorActiveIdx];
        if (!page) return;

        const canvas = $('editorCanvas');
        const rect = canvas.getBoundingClientRect();
        const relX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const relY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

        page.corners[state.draggingHandleIdx] = {
            x: relX / rect.width,
            y: relY / rect.height
        };
        page.croppedCanvas = null;
        renderCropOverlay();
        updateLoupe(relX, relY, page.corners[state.draggingHandleIdx]);
    }

    function onCropPointerUp() {
        if (state.draggingHandleIdx < 0) return;
        state.draggingHandleIdx = -1;
        document.querySelectorAll('.crop-handle.dragging').forEach(el => el.classList.remove('dragging'));
        $('magnifierLoupe').classList.add('hidden');
    }

    function updateLoupe(dispX, dispY, normPt) {
        const loupe = $('magnifierLoupe');
        const lCanvas = $('magnifierCanvas');
        const srcCanvas = $('editorCanvas');
        if (!srcCanvas.width || !srcCanvas.height) return;

        loupe.classList.remove('hidden');
        const rect = srcCanvas.getBoundingClientRect();

        // Position loupe away from finger/cursor
        const offsetX = dispX < rect.width * 0.5 ? 28 : -168;
        const offsetY = dispY < rect.height * 0.45 ? 28 : -168;
        loupe.style.left = `${Math.max(4, Math.min(rect.width - 144, dispX + offsetX))}px`;
        loupe.style.top = `${Math.max(4, Math.min(rect.height - 144, dispY + offsetY))}px`;

        const lCtx = lCanvas.getContext('2d');
        const zoom = 2.6;
        const sw = lCanvas.width / zoom;
        const sh = lCanvas.height / zoom;
        const sx = normPt.x * srcCanvas.width - sw / 2;
        const sy = normPt.y * srcCanvas.height - sh / 2;

        lCtx.fillStyle = '#020617';
        lCtx.fillRect(0, 0, lCanvas.width, lCanvas.height);
        lCtx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, lCanvas.width, lCanvas.height);
    }

    // ==================== SAVE EDITOR OUTPUT ====================
    async function ensureAllPagesProcessed() {
        for (const page of state.editorPages) {
            if (!page.cropped || !page.croppedCanvas) {
                const img = await ImageEngine.loadImage(page.originalDataUrl);
                page.croppedCanvas = ImageEngine.perspectiveWarp(img, page.corners);
                page.cropped = true;
                const filtered = ImageEngine.applyFilter(page.croppedCanvas, page.filter);
                page.processedDataUrl = filtered.toDataURL('image/jpeg', 0.9);
            }
        }
    }

    async function handleEditorSaveClick() {
        if (state.editorPages.length === 0) return;
        setEditorProcessing(true);
        await tick();
        try {
            await ensureAllPagesProcessed();
            if (state.editorMode === 'edit_page') {
                const p = state.editorPages[0];
                const res = await apiCall('update_page', {
                    documentId: state.editorTargetDocId,
                    pageId: state.editorTargetPageId,
                    originalDataUrl: p.originalDataUrl,
                    processedDataUrl: p.processedDataUrl,
                    filter: p.filter,
                    rotation: p.rotation,
                    corners: p.corners
                });
                updateLocalDocument(res.document);
                closeEditor();
                renderDocumentDetail();
                showToast('Page updated.', 'success');
            } else if (state.editorMode === 'append_doc') {
                const res = await apiCall('add_pages', {
                    documentId: state.editorTargetDocId,
                    pages: state.editorPages.map(p => ({
                        originalDataUrl: p.originalDataUrl,
                        processedDataUrl: p.processedDataUrl,
                        filter: p.filter,
                        rotation: p.rotation,
                        corners: p.corners
                    }))
                });
                updateLocalDocument(res.document);
                state.stats = res.stats || state.stats;
                closeEditor();
                renderSidebar();
                renderDocumentDetail();
                showToast(`Added ${state.editorPages.length} page(s).`, 'success');
            } else {
                // Open Save Scanned Document modal
                $('saveDocNameInput').value = defaultScanName();
                populateFolderSelect($('saveDocFolderSelect'), state.activeFolder !== 'all' && state.activeFolder !== 'unfiled' ? state.activeFolder : 'root');
                openModal('modalSaveDoc');
            }
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            setEditorProcessing(false);
        }
    }

    async function confirmSaveNewDocument() {
        const name = $('saveDocNameInput').value.trim() || defaultScanName();
        const folderId = $('saveDocFolderSelect').value;
        $('btnConfirmSaveDoc').disabled = true;
        try {
            await apiCall('save_document', {
                name,
                folderId: folderId === 'root' ? null : folderId,
                pages: state.editorPages.map(p => ({
                    originalDataUrl: p.originalDataUrl,
                    processedDataUrl: p.processedDataUrl,
                    filter: p.filter,
                    rotation: p.rotation,
                    corners: p.corners
                }))
            });
            closeModal('modalSaveDoc');
            closeEditor();
            await loadLibrary();
            showToast('Document saved.', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            $('btnConfirmSaveDoc').disabled = false;
        }
    }

    // ==================== PDF EXPORT ====================
    async function openPdfExportModal() {
        const doc = getActiveDoc();
        if (!doc) return;
        $('pdfFilenameInput').value = doc.name;
        openModal('modalPdfExport');
        await generatePdfPreview();
    }

    async function buildPdfBlob(doc, pageSize = 'a4') {
        const { jsPDF } = window.jspdf;
        let pdf = null;

        for (let i = 0; i < doc.pages.length; i++) {
            const p = doc.pages[i];
            const img = await ImageEngine.loadImage(`${PAGES_BASE}${p.processedFile}`);
            const c = ImageEngine.imageToCanvas(img, 1800);
            const dataUrl = c.toDataURL('image/jpeg', 0.92);
            const isLandscape = c.width > c.height;

            if (pageSize === 'auto') {
                const mmW = (c.width * 25.4) / 150;
                const mmH = (c.height * 25.4) / 150;
                if (i === 0) {
                    pdf = new jsPDF({ orientation: isLandscape ? 'l' : 'p', unit: 'mm', format: [mmW, mmH] });
                } else {
                    pdf.addPage([mmW, mmH], isLandscape ? 'l' : 'p');
                }
                pdf.addImage(dataUrl, 'JPEG', 0, 0, mmW, mmH, undefined, 'FAST');
            } else {
                const orient = isLandscape ? 'l' : 'p';
                if (i === 0) {
                    pdf = new jsPDF({ orientation: orient, unit: 'mm', format: pageSize });
                } else {
                    pdf.addPage(pageSize, orient);
                }
                const pw = pdf.internal.pageSize.getWidth();
                const ph = pdf.internal.pageSize.getHeight();
                const margin = 6;
                const availW = pw - margin * 2;
                const availH = ph - margin * 2;
                const ratio = Math.min(availW / c.width, availH / c.height);
                const drawW = c.width * ratio;
                const drawH = c.height * ratio;
                const x = (pw - drawW) / 2;
                const y = (ph - drawH) / 2;
                pdf.addImage(dataUrl, 'JPEG', x, y, drawW, drawH, undefined, 'FAST');
            }
        }
        return pdf.output('blob');
    }

    async function generatePdfPreview() {
        const doc = getActiveDoc();
        if (!doc) return;
        $('pdfPreviewLoading').classList.remove('hidden');
        try {
            if (state.pdfBlobUrl) URL.revokeObjectURL(state.pdfBlobUrl);
            const size = $('pdfPageSizeSelect').value;
            const blob = await buildPdfBlob(doc, size);
            state.pdfBlob = blob;
            state.pdfBlobUrl = URL.createObjectURL(blob);
            $('pdfPreviewFrame').src = state.pdfBlobUrl;
        } catch (err) {
            showToast(`PDF generation failed: ${err.message}`, 'error');
        } finally {
            $('pdfPreviewLoading').classList.add('hidden');
        }
    }

    function downloadGeneratedPdf() {
        if (!state.pdfBlobUrl) return;
        const name = sanitizeFilename($('pdfFilenameInput').value.trim() || 'Scan') + '.pdf';
        triggerBlobDownload(state.pdfBlobUrl, name);
        showToast('PDF downloaded.', 'success');
    }

    function printGeneratedPdf() {
        const frame = $('pdfPreviewFrame');
        if (frame && frame.contentWindow) {
            frame.contentWindow.focus();
            frame.contentWindow.print();
        }
    }

    async function printDocumentDirect(doc) {
        showToast('Preparing PDF for printing...', 'info');
        try {
            const blob = await buildPdfBlob(doc, 'a4');
            const url = URL.createObjectURL(blob);
            const win = window.open(url, '_blank');
            if (win) {
                win.onload = () => win.print();
            } else {
                openPdfExportModal();
            }
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    async function shareGeneratedPdf() {
        if (!state.pdfBlob) return;
        const filename = sanitizeFilename($('pdfFilenameInput').value.trim() || 'Scan') + '.pdf';
        const file = new File([state.pdfBlob], filename, { type: 'application/pdf' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            try {
                await navigator.share({ title: filename, files: [file] });
                return;
            } catch (_) { /* cancelled */ }
        }
        downloadGeneratedPdf();
        showToast('Web Share unavailable here — PDF downloaded instead.', 'info');
    }

    function emailDocument(doc) {
        openEmailModal(doc, 'pdf');
    }

    function openEmailModal(doc, format = 'pdf') {
        state.emailFormat = format;
        const ocrSummary = (doc.pages || [])
            .map((p, i) => p.ocrText ? `--- Page ${i + 1} ---\n${p.ocrText}` : '')
            .filter(Boolean)
            .join('\n\n');
        $('emailToInput').value = '';
        $('emailSubjectInput').value = `Scanned Document: ${doc.name}`;
        $('emailBodyInput').value =
            `Hi,\n\nPlease find the scanned document "${doc.name}" (${doc.pages.length} page${doc.pages.length === 1 ? '' : 's'}) attached.\n` +
            (ocrSummary ? `\nExtracted OCR Text:\n${ocrSummary.slice(0, 1500)}` : '');
        $('emailAutoDownload').checked = true;
        $('emailAutoDownloadLabel').textContent = format === 'jpg'
            ? 'Automatically download JPG file(s) so you can attach them'
            : 'Automatically download PDF file so you can attach it';
        openModal('modalEmailDoc');
        setTimeout(() => $('emailToInput').focus(), 50);
    }

    async function dispatchEmail(provider) {
        const doc = getActiveDoc();
        const to = $('emailToInput').value.trim();
        const subject = $('emailSubjectInput').value.trim() || 'Scanned Document';
        const body = $('emailBodyInput').value;
        const autoDownload = $('emailAutoDownload').checked;

        if (autoDownload && doc) {
            try {
                if (state.emailFormat === 'jpg') {
                    await downloadSelectedJpgs();
                } else if (state.pdfBlobUrl) {
                    downloadGeneratedPdf();
                } else {
                    const blob = await buildPdfBlob(doc, 'a4');
                    const url = URL.createObjectURL(blob);
                    triggerBlobDownload(url, `${sanitizeFilename(doc.name)}.pdf`);
                    setTimeout(() => URL.revokeObjectURL(url), 5000);
                }
            } catch (err) {
                showToast(err.message, 'error');
            }
        }

        const encTo = encodeURIComponent(to);
        const encSub = encodeURIComponent(subject);
        const encBody = encodeURIComponent(body);

        if (provider === 'gmail') {
            window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${encTo}&su=${encSub}&body=${encBody}`, '_blank', 'noopener');
            showToast('Opened Gmail compose window.', 'success');
        } else if (provider === 'outlook') {
            window.open(`https://outlook.live.com/mail/0/deeplink/compose?to=${encTo}&subject=${encSub}&body=${encBody}`, '_blank', 'noopener');
            showToast('Opened Outlook Web compose window.', 'success');
        } else {
            const a = document.createElement('a');
            a.href = `mailto:${encTo}?subject=${encSub}&body=${encBody}`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            showToast('Triggered default Mail app.', 'info');
        }
        closeModal('modalEmailDoc');
    }

    async function copyEmailContent() {
        const subject = $('emailSubjectInput').value.trim();
        const body = $('emailBodyInput').value;
        const full = `Subject: ${subject}\n\n${body}`;
        try {
            await navigator.clipboard.writeText(full);
            showToast('Email subject and body copied.', 'success');
        } catch (_) {
            $('emailBodyInput').select();
            document.execCommand('copy');
            showToast('Email body copied.', 'success');
        }
    }

    // ==================== JPG EXPORT ====================
    function openJpgExportModal() {
        const doc = getActiveDoc();
        if (!doc) return;
        $('jpgQualitySlider').value = 92;
        $('jpgQualityValue').textContent = '92%';
        $('jpgPagesChecklist').innerHTML = doc.pages.map((p, i) => `
            <label class="checkbox-row">
                <input type="checkbox" value="${i}" checked>
                <span>Page ${i + 1}</span>
            </label>
        `).join('');
        openModal('modalJpgExport');
    }

    async function getSelectedJpgFiles() {
        const doc = getActiveDoc();
        if (!doc) return [];
        const quality = Number($('jpgQualitySlider').value) / 100;
        const indices = Array.from($('jpgPagesChecklist').querySelectorAll('input:checked'))
            .map(el => Number(el.value));
        if (indices.length === 0) {
            showToast('Select at least one page.', 'info');
            return [];
        }
        const baseName = sanitizeFilename(doc.name);
        const results = [];
        for (const idx of indices) {
            const p = doc.pages[idx];
            const img = await ImageEngine.loadImage(`${PAGES_BASE}${p.processedFile}`);
            const canvas = ImageEngine.imageToCanvas(img, 2200);
            const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality));
            const filename = indices.length === 1 ? `${baseName}.jpg` : `${baseName}_page_${idx + 1}.jpg`;
            results.push({ blob, filename });
        }
        return results;
    }

    async function downloadSelectedJpgs() {
        const items = await getSelectedJpgFiles();
        if (items.length === 0) return;

        if (items.length === 1) {
            const url = URL.createObjectURL(items[0].blob);
            triggerBlobDownload(url, items[0].filename);
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            showToast('JPG downloaded.', 'success');
        } else if (window.JSZip) {
            const zip = new JSZip();
            items.forEach(it => zip.file(it.filename, it.blob));
            const zipBlob = await zip.generateAsync({ type: 'blob' });
            const url = URL.createObjectURL(zipBlob);
            const doc = getActiveDoc();
            triggerBlobDownload(url, `${sanitizeFilename(doc.name)}_pages.zip`);
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            showToast(`Downloaded ${items.length} JPGs as ZIP.`, 'success');
        } else {
            items.forEach(it => {
                const url = URL.createObjectURL(it.blob);
                triggerBlobDownload(url, it.filename);
            });
        }
    }

    async function shareSelectedJpgs() {
        const items = await getSelectedJpgFiles();
        if (items.length === 0) return;
        const files = items.map(it => new File([it.blob], it.filename, { type: 'image/jpeg' }));
        if (navigator.canShare && navigator.canShare({ files })) {
            try {
                await navigator.share({ title: items[0].filename, files });
                return;
            } catch (_) { /* cancelled */ }
        }
        await downloadSelectedJpgs();
    }

    // ==================== OCR TEXT RECOGNITION (TESSERACT.JS + TRANSLATE) ====================
    function openOcrModal() {
        const doc = getActiveDoc();
        if (!doc) return;
        state.ocrDrafts = {};
        state.ocrRawDrafts = {};
        doc.pages.forEach(p => {
            state.ocrDrafts[p.id] = p.ocrText || '';
            state.ocrRawDrafts[p.id] = p.ocrText || '';
        });

        const select = $('ocrPageSelect');
        select.innerHTML = doc.pages.map((p, i) => `<option value="${escapeAttr(p.id)}">Page ${i + 1}</option>`).join('');
        $('ocrProgressWrap').classList.add('hidden');
        onOcrPageChange();
        openModal('modalOcr');
    }

    function onOcrPageChange() {
        const pageId = $('ocrPageSelect').value;
        $('ocrResultTextarea').value = state.ocrDrafts[pageId] || '';
    }

    function parseSelectedOcrLang() {
        const val = $('ocrLangSelect').value || 'eng|en';
        const [ocrLang, translateLang] = val.split('|');
        return { ocrLang: ocrLang || 'eng', translateLang: translateLang || 'en' };
    }

    async function runOcr(allPages = false) {
        if (state.ocrRunning) return;
        const doc = getActiveDoc();
        if (!doc) return;
        if (!window.Tesseract) {
            showToast('Tesseract OCR engine failed to load.', 'error');
            return;
        }

        const { ocrLang, translateLang } = parseSelectedOcrLang();
        const shouldTranslate = $('ocrAutoTranslate').checked;
        const targetPages = allPages
            ? doc.pages
            : doc.pages.filter(p => p.id === $('ocrPageSelect').value);

        if (targetPages.length === 0) return;

        state.ocrRunning = true;
        $('btnOcrRecognize').disabled = true;
        $('btnOcrAll').disabled = true;
        $('ocrProgressWrap').classList.remove('hidden');

        let worker = null;
        try {
            updateOcrProgress(5, `Loading OCR language model (${ocrLang})...`);
            worker = await Tesseract.createWorker(ocrLang, 1, {
                logger: m => {
                    const pct = Math.round((m.progress || 0) * 100);
                    updateOcrProgress(pct, m.status || 'Recognizing text...');
                }
            });

            const entriesToSave = {};
            for (let i = 0; i < targetPages.length; i++) {
                const page = targetPages[i];
                const prefix = targetPages.length > 1 ? `Page ${i + 1}/${targetPages.length}: ` : '';
                updateOcrProgress(10, `${prefix}Recognizing text...`);

                const result = await worker.recognize(`${PAGES_BASE}${page.processedFile}`);
                const rawText = (result.data?.text || '').trim();
                state.ocrRawDrafts[page.id] = rawText;

                let finalText = rawText;
                if (shouldTranslate && rawText) {
                    updateOcrProgress(92, `${prefix}Converting to selected language...`);
                    const tr = await apiCall('translate', { text: rawText, targetLang: translateLang });
                    finalText = (tr.translatedText || rawText).trim();
                }

                state.ocrDrafts[page.id] = finalText;
                entriesToSave[page.id] = finalText;

                if (page.id === $('ocrPageSelect').value) {
                    $('ocrResultTextarea').value = finalText;
                }
            }

            // Auto-save recognized text to server
            const res = await apiCall('save_ocr', { documentId: doc.id, entries: entriesToSave });
            updateLocalDocument(res.document);
            updateOcrProgress(100, 'OCR completed and saved.');
            showToast('OCR completed and saved.', 'success');
        } catch (err) {
            updateOcrProgress(0, `Error: ${err.message}`);
            showToast(`OCR failed: ${err.message}`, 'error');
        } finally {
            if (worker) {
                try { await worker.terminate(); } catch (_) {}
            }
            state.ocrRunning = false;
            $('btnOcrRecognize').disabled = false;
            $('btnOcrAll').disabled = false;
        }
    }

    async function translateCurrentOcrText() {
        if (state.ocrRunning) return;
        const { translateLang } = parseSelectedOcrLang();
        const pageId = $('ocrPageSelect').value;
        const currentText = ($('ocrResultTextarea').value || '').trim();
        if (!currentText) return;

        const sourceText = (state.ocrRawDrafts[pageId] && state.ocrRawDrafts[pageId].trim())
            ? state.ocrRawDrafts[pageId]
            : currentText;
        state.ocrRawDrafts[pageId] = sourceText;

        $('ocrProgressWrap').classList.remove('hidden');
        updateOcrProgress(55, 'Converting text to selected language...');
        try {
            const tr = await apiCall('translate', { text: sourceText, targetLang: translateLang });
            const translated = (tr.translatedText || '').trim();
            $('ocrResultTextarea').value = translated;
            state.ocrDrafts[pageId] = translated;
            updateOcrProgress(100, 'Language updated.');
        } catch (err) {
            updateOcrProgress(0, `Error: ${err.message}`);
            showToast(err.message, 'error');
        }
    }

    function updateOcrProgress(pct, status) {
        $('ocrProgressBar').style.width = `${pct}%`;
        $('ocrPercentText').textContent = `${pct}%`;
        $('ocrStatusText').textContent = status;
    }

    async function copyOcrText() {
        const text = $('ocrResultTextarea').value;
        if (!text) {
            showToast('No text to copy.', 'info');
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            showToast('Text copied to clipboard.', 'success');
        } catch (_) {
            $('ocrResultTextarea').select();
            document.execCommand('copy');
            showToast('Text copied to clipboard.', 'success');
        }
    }

    async function saveOcrToServer() {
        const doc = getActiveDoc();
        if (!doc) return;
        const pageId = $('ocrPageSelect').value;
        state.ocrDrafts[pageId] = $('ocrResultTextarea').value;
        try {
            const res = await apiCall('save_ocr', {
                documentId: doc.id,
                entries: state.ocrDrafts
            });
            updateLocalDocument(res.document);
            showToast('OCR text saved.', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    function downloadOcrTxt() {
        const doc = getActiveDoc();
        if (!doc) return;
        const text = $('ocrResultTextarea').value;
        if (!text.trim()) {
            showToast('No recognized text to download.', 'info');
            return;
        }
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        triggerBlobDownload(url, `${sanitizeFilename(doc.name)}_ocr.txt`);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    // ==================== SPLIT & MERGE ====================
    function openSplitModal() {
        const doc = getActiveDoc();
        if (!doc) return;
        $('splitNewNameInput').value = `${doc.name} (Extracted)`;
        $('splitRemoveOriginal').checked = false;
        $('splitPagesChecklist').innerHTML = doc.pages.map((p, i) => `
            <label class="checkbox-row">
                <input type="checkbox" value="${escapeAttr(p.id)}">
                <span>Page ${i + 1}</span>
            </label>
        `).join('');
        openModal('modalSplit');
    }

    async function confirmSplitDocument() {
        const doc = getActiveDoc();
        if (!doc) return;
        const pageIds = Array.from($('splitPagesChecklist').querySelectorAll('input:checked')).map(el => el.value);
        if (pageIds.length === 0) {
            showToast('Select at least one page to extract.', 'info');
            return;
        }
        const newName = $('splitNewNameInput').value.trim();
        const removeFromOriginal = $('splitRemoveOriginal').checked;
        try {
            const res = await apiCall('split_document', {
                documentId: doc.id,
                pageIds,
                newName,
                removeFromOriginal
            });
            closeModal('modalSplit');
            await loadLibrary();
            if (res.sourceDeleted) {
                openDocumentDetail(res.newDocument.id);
            } else {
                renderDocumentDetail();
            }
            showToast(`Extracted ${pageIds.length} page(s) into "${res.newDocument.name}".`, 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    function openMergeModal(preselectedIds = []) {
        if (state.documents.length < 2) {
            showToast('You need at least 2 documents to merge.', 'info');
            return;
        }
        const preSet = new Set(preselectedIds);
        $('mergeNewNameInput').value = `Merged Scan ${formatDateTimeShort()}`;
        populateFolderSelect($('mergeFolderSelect'), 'root');
        $('mergeDocsChecklist').innerHTML = state.documents.map(d => `
            <label class="checkbox-row">
                <input type="checkbox" value="${escapeAttr(d.id)}" ${preSet.has(d.id) ? 'checked' : ''}>
                <span>${escapeHtml(d.name)} (${d.pages.length} ${d.pages.length === 1 ? 'pg' : 'pgs'})</span>
            </label>
        `).join('');
        openModal('modalMerge');
    }

    async function confirmMergeDocuments() {
        const docIds = Array.from($('mergeDocsChecklist').querySelectorAll('input:checked')).map(el => el.value);
        if (docIds.length < 2) {
            showToast('Select at least 2 documents to merge.', 'info');
            return;
        }
        const newName = $('mergeNewNameInput').value.trim();
        const folderId = $('mergeFolderSelect').value;
        try {
            const res = await apiCall('merge_documents', {
                documentIds: docIds,
                newName,
                folderId: folderId === 'root' ? null : folderId
            });
            closeModal('modalMerge');
            setSelectMode(false);
            await loadLibrary();
            showToast(`Merged into "${res.document.name}".`, 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    // ==================== BACKUP & RESTORE ====================
    async function restoreBackupArchive() {
        const fileInput = $('restoreZipInput');
        if (!fileInput.files || fileInput.files.length === 0) {
            showToast('Please select a backup .zip file first.', 'info');
            return;
        }
        const mode = $('restoreModeSelect').value;
        const doRestore = async () => {
            const fd = new FormData();
            fd.append('backup', fileInput.files[0]);
            fd.append('mode', mode);
            $('btnRestoreBackup').disabled = true;
            try {
                const res = await apiCall('restore', fd, 'POST');
                fileInput.value = '';
                closeModal('modalBackup');
                await loadLibrary();
                showToast(`Restored ${res.restoredDocuments} document(s).`, 'success');
            } catch (err) {
                showToast(err.message, 'error');
            } finally {
                $('btnRestoreBackup').disabled = false;
            }
        };

        if (mode === 'replace') {
            showConfirm(
                'Replace All Documents',
                'This will permanently overwrite your current library with the backup archive. Continue?',
                doRestore
            );
        } else {
            await doRestore();
        }
    }

    // ==================== FOLDER & RENAME & MOVE MODALS ====================
    function openFolderModal(mode = 'create', id = null, existingName = '') {
        state.folderModalMode = mode;
        state.folderModalId = id;
        $('modalFolderTitle').textContent = mode === 'rename' ? 'Rename Folder' : 'New Folder';
        $('folderNameInput').value = existingName;
        openModal('modalFolder');
        setTimeout(() => $('folderNameInput').focus(), 50);
    }

    async function confirmFolderModal() {
        const name = $('folderNameInput').value.trim();
        if (!name) {
            showToast('Enter a folder name.', 'info');
            return;
        }
        try {
            if (state.folderModalMode === 'rename') {
                await apiCall('rename_folder', { id: state.folderModalId, name });
                showToast('Folder renamed.', 'success');
            } else {
                await apiCall('create_folder', { name });
                showToast('Folder created.', 'success');
            }
            closeModal('modalFolder');
            await loadLibrary();
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    function openRenameDocModal(docId, currentName) {
        state.renameDocId = docId;
        $('renameDocInput').value = currentName;
        openModal('modalRenameDoc');
        setTimeout(() => $('renameDocInput').focus(), 50);
    }

    async function confirmRenameDoc() {
        const name = $('renameDocInput').value.trim();
        if (!name) return;
        try {
            const res = await apiCall('update_document', { id: state.renameDocId, name });
            updateLocalDocument(res.document);
            closeModal('modalRenameDoc');
            renderLibrary();
            if (state.activeDocId === state.renameDocId) renderDocumentDetail();
            showToast('Document renamed.', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    function openMoveFolderModal(docIds) {
        state.moveDocIds = docIds;
        populateFolderSelect($('moveFolderSelect'), 'root');
        openModal('modalMoveFolder');
    }

    async function confirmMoveFolder() {
        const folderId = $('moveFolderSelect').value;
        try {
            for (const id of state.moveDocIds) {
                await apiCall('update_document', { id, folderId: folderId === 'root' ? null : folderId });
            }
            closeModal('modalMoveFolder');
            setSelectMode(false);
            await loadLibrary();
            showToast('Moved document(s).', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    function populateFolderSelect(selectEl, selectedVal = 'root') {
        selectEl.innerHTML = `<option value="root">Root (No Folder)</option>` +
            state.folders.map(f => `<option value="${escapeAttr(f.id)}">${escapeHtml(f.name)}</option>`).join('');
        selectEl.value = selectedVal || 'root';
    }

    // ==================== GENERIC MODAL & TOAST HELPERS ====================
    function openModal(id) {
        $(id).classList.remove('hidden');
        refreshIcons();
    }

    function closeModal(id) {
        $(id).classList.add('hidden');
        if (id === 'modalPdfExport' && state.pdfBlobUrl) {
            URL.revokeObjectURL(state.pdfBlobUrl);
            state.pdfBlobUrl = null;
            state.pdfBlob = null;
            $('pdfPreviewFrame').src = 'about:blank';
        }
    }

    function showConfirm(title, message, onConfirm) {
        $('confirmTitle').textContent = title;
        $('confirmMessage').textContent = message;
        state.confirmCallback = onConfirm;
        openModal('modalConfirm');
    }

    function showToast(message, type = 'info') {
        const stack = $('toastStack');
        const el = document.createElement('div');
        el.className = `toast ${type}`;
        el.textContent = message;
        stack.appendChild(el);
        setTimeout(() => {
            el.style.opacity = '0';
            el.style.transform = 'translateY(8px)';
            el.style.transition = '180ms ease';
            setTimeout(() => el.remove(), 200);
        }, 3200);
    }

    // ==================== UTILITIES ====================
    function tick() {
        return new Promise(r => setTimeout(r, 25));
    }

    function triggerBlobDownload(url, filename) {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    function sanitizeFilename(name) {
        return name.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'Scan';
    }

    function defaultScanName() {
        return `Scan ${formatDateTimeShort()}`;
    }

    function formatDateTimeShort() {
        const d = new Date();
        const pad = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    function formatDate(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }

    function formatBytes(bytes) {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function escapeAttr(str) {
        return escapeHtml(str).replace(/'/g, '&#39;');
    }
})();
