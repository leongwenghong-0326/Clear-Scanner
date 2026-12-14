<?php
declare(strict_types=1);

// ClearScan Studio - Backend REST API
// Handles persistent document/folder storage, page images, OCR text, splitting, merging, and ZIP backup/restore.

header('X-Content-Type-Options: nosniff');

define('STORAGE_DIR', __DIR__ . DIRECTORY_SEPARATOR . 'storage');
define('PAGES_DIR', STORAGE_DIR . DIRECTORY_SEPARATOR . 'pages');
define('DATA_FILE', STORAGE_DIR . DIRECTORY_SEPARATOR . 'data.json');

ensureStorage();

$action = $_REQUEST['action'] ?? '';

try {
    switch ($action) {
        case 'init':
            handleInit();
            break;
        case 'create_folder':
            handleCreateFolder();
            break;
        case 'rename_folder':
            handleRenameFolder();
            break;
        case 'delete_folder':
            handleDeleteFolder();
            break;
        case 'save_document':
            handleSaveDocument();
            break;
        case 'update_document':
            handleUpdateDocument();
            break;
        case 'delete_documents':
            handleDeleteDocuments();
            break;
        case 'add_pages':
            handleAddPages();
            break;
        case 'update_page':
            handleUpdatePage();
            break;
        case 'reorder_pages':
            handleReorderPages();
            break;
        case 'delete_page':
            handleDeletePage();
            break;
        case 'save_ocr':
            handleSaveOcr();
            break;
        case 'split_document':
            handleSplitDocument();
            break;
        case 'merge_documents':
            handleMergeDocuments();
            break;
        case 'backup':
            handleBackup();
            break;
        case 'restore':
            handleRestore();
            break;
        case 'translate':
            handleTranslate();
            break;
        default:
            jsonResponse(['success' => false, 'error' => 'Invalid API action'], 400);
    }
} catch (Throwable $e) {
    jsonResponse(['success' => false, 'error' => $e->getMessage()], 500);
}

function ensureStorage(): void
{
    if (!is_dir(STORAGE_DIR)) {
        mkdir(STORAGE_DIR, 0775, true);
    }
    if (!is_dir(PAGES_DIR)) {
        mkdir(PAGES_DIR, 0775, true);
    }
    if (!file_exists(DATA_FILE)) {
        $initial = [
            'version' => 1,
            'folders' => [],
            'documents' => []
        ];
        file_put_contents(DATA_FILE, json_encode($initial, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }
}

function readData(): array
{
    $raw = @file_get_contents(DATA_FILE);
    if ($raw === false) {
        return ['version' => 1, 'folders' => [], 'documents' => []];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        return ['version' => 1, 'folders' => [], 'documents' => []];
    }
    $decoded['folders'] = $decoded['folders'] ?? [];
    $decoded['documents'] = $decoded['documents'] ?? [];
    return $decoded;
}

function writeData(array $data): void
{
    $fp = fopen(DATA_FILE, 'c+');
    if (!$fp) {
        throw new RuntimeException('Unable to open data store for writing.');
    }
    if (flock($fp, LOCK_EX)) {
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
        fflush($fp);
        flock($fp, LOCK_UN);
    }
    fclose($fp);
}

function getJsonBody(): array
{
    $raw = file_get_contents('php://input');
    if (!$raw) {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function jsonResponse(array $payload, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_SLASHES);
    exit;
}

function generateId(string $prefix): string
{
    return $prefix . '_' . bin2hex(random_bytes(6));
}

function saveDataUrlImage(string $dataUrl, string $prefix): string
{
    if (!preg_match('/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i', $dataUrl, $matches)) {
        throw new InvalidArgumentException('Invalid image data format.');
    }
    $ext = strtolower($matches[1]);
    if ($ext === 'jpeg') {
        $ext = 'jpg';
    }
    $binary = base64_decode($matches[2], true);
    if ($binary === false) {
        throw new InvalidArgumentException('Failed to decode base64 image.');
    }
    $filename = $prefix . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
    $path = PAGES_DIR . DIRECTORY_SEPARATOR . $filename;
    if (file_put_contents($path, $binary) === false) {
        throw new RuntimeException('Failed to write image file.');
    }
    return $filename;
}

function deletePageFiles(array $page): void
{
    foreach (['originalFile', 'processedFile'] as $key) {
        if (!empty($page[$key])) {
            $safe = basename((string)$page[$key]);
            $path = PAGES_DIR . DIRECTORY_SEPARATOR . $safe;
            if (is_file($path)) {
                @unlink($path);
            }
        }
    }
}

function computeStorageStats(array $data): array
{
    $totalBytes = 0;
    $totalPages = 0;
    foreach ($data['documents'] as $doc) {
        $pages = $doc['pages'] ?? [];
        $totalPages += count($pages);
    }
    $files = glob(PAGES_DIR . DIRECTORY_SEPARATOR . '*');
    if (is_array($files)) {
        foreach ($files as $f) {
            if (is_file($f)) {
                $totalBytes += filesize($f);
            }
        }
    }
    return [
        'documentCount' => count($data['documents']),
        'folderCount' => count($data['folders']),
        'pageCount' => $totalPages,
        'storageBytes' => $totalBytes
    ];
}

function handleInit(): void
{
    $data = readData();
    jsonResponse([
        'success' => true,
        'folders' => $data['folders'],
        'documents' => $data['documents'],
        'stats' => computeStorageStats($data)
    ]);
}

function handleCreateFolder(): void
{
    $body = getJsonBody();
    $name = trim((string)($body['name'] ?? ''));
    if ($name === '') {
        jsonResponse(['success' => false, 'error' => 'Folder name is required.'], 400);
    }
    $data = readData();
    $folder = [
        'id' => generateId('fld'),
        'name' => $name,
        'createdAt' => gmdate('c')
    ];
    $data['folders'][] = $folder;
    writeData($data);
    jsonResponse(['success' => true, 'folder' => $folder, 'stats' => computeStorageStats($data)]);
}

function handleRenameFolder(): void
{
    $body = getJsonBody();
    $id = (string)($body['id'] ?? '');
    $name = trim((string)($body['name'] ?? ''));
    if ($id === '' || $name === '') {
        jsonResponse(['success' => false, 'error' => 'Folder ID and name are required.'], 400);
    }
    $data = readData();
    $found = false;
    foreach ($data['folders'] as &$folder) {
        if ($folder['id'] === $id) {
            $folder['name'] = $name;
            $found = true;
            break;
        }
    }
    unset($folder);
    if (!$found) {
        jsonResponse(['success' => false, 'error' => 'Folder not found.'], 404);
    }
    writeData($data);
    jsonResponse(['success' => true]);
}

function handleDeleteFolder(): void
{
    $body = getJsonBody();
    $id = (string)($body['id'] ?? '');
    if ($id === '') {
        jsonResponse(['success' => false, 'error' => 'Folder ID is required.'], 400);
    }
    $data = readData();
    $data['folders'] = array_values(array_filter($data['folders'], fn($f) => $f['id'] !== $id));
    foreach ($data['documents'] as &$doc) {
        if (($doc['folderId'] ?? null) === $id) {
            $doc['folderId'] = null;
        }
    }
    unset($doc);
    writeData($data);
    jsonResponse(['success' => true, 'stats' => computeStorageStats($data)]);
}

function handleSaveDocument(): void
{
    $body = getJsonBody();
    $name = trim((string)($body['name'] ?? ''));
    if ($name === '') {
        $name = 'Scan ' . date('Y-m-d H:i');
    }
    $folderId = $body['folderId'] ?? null;
    if ($folderId === '' || $folderId === 'root') {
        $folderId = null;
    }
    $rawPages = $body['pages'] ?? [];
    if (!is_array($rawPages) || count($rawPages) === 0) {
        jsonResponse(['success' => false, 'error' => 'At least one page is required.'], 400);
    }

    $pages = [];
    foreach ($rawPages as $p) {
        $origData = (string)($p['originalDataUrl'] ?? '');
        $procData = (string)($p['processedDataUrl'] ?? $origData);
        if ($origData === '' || $procData === '') {
            continue;
        }
        $origFile = saveDataUrlImage($origData, 'orig');
        $procFile = saveDataUrlImage($procData, 'proc');
        $pages[] = [
            'id' => generateId('pg'),
            'originalFile' => $origFile,
            'processedFile' => $procFile,
            'filter' => (string)($p['filter'] ?? 'clear'),
            'rotation' => (int)($p['rotation'] ?? 0),
            'corners' => $p['corners'] ?? null,
            'ocrText' => (string)($p['ocrText'] ?? '')
        ];
    }

    if (count($pages) === 0) {
        jsonResponse(['success' => false, 'error' => 'No valid pages provided.'], 400);
    }

    $now = gmdate('c');
    $doc = [
        'id' => generateId('doc'),
        'name' => $name,
        'folderId' => $folderId,
        'createdAt' => $now,
        'updatedAt' => $now,
        'pages' => $pages
    ];

    $data = readData();
    array_unshift($data['documents'], $doc);
    writeData($data);

    jsonResponse(['success' => true, 'document' => $doc, 'stats' => computeStorageStats($data)]);
}

function handleUpdateDocument(): void
{
    $body = getJsonBody();
    $id = (string)($body['id'] ?? '');
    if ($id === '') {
        jsonResponse(['success' => false, 'error' => 'Document ID is required.'], 400);
    }
    $data = readData();
    $updatedDoc = null;
    foreach ($data['documents'] as &$doc) {
        if ($doc['id'] === $id) {
            if (isset($body['name'])) {
                $trimmed = trim((string)$body['name']);
                if ($trimmed !== '') {
                    $doc['name'] = $trimmed;
                }
            }
            if (array_key_exists('folderId', $body)) {
                $fid = $body['folderId'];
                $doc['folderId'] = ($fid === '' || $fid === 'root') ? null : $fid;
            }
            $doc['updatedAt'] = gmdate('c');
            $updatedDoc = $doc;
            break;
        }
    }
    unset($doc);
    if ($updatedDoc === null) {
        jsonResponse(['success' => false, 'error' => 'Document not found.'], 404);
    }
    writeData($data);
    jsonResponse(['success' => true, 'document' => $updatedDoc]);
}

function handleDeleteDocuments(): void
{
    $body = getJsonBody();
    $ids = $body['ids'] ?? [];
    if (!is_array($ids) || count($ids) === 0) {
        jsonResponse(['success' => false, 'error' => 'Document IDs are required.'], 400);
    }
    $idSet = array_flip($ids);
    $data = readData();
    $remaining = [];
    foreach ($data['documents'] as $doc) {
        if (isset($idSet[$doc['id']])) {
            foreach ($doc['pages'] ?? [] as $page) {
                deletePageFiles($page);
            }
        } else {
            $remaining[] = $doc;
        }
    }
    $data['documents'] = $remaining;
    writeData($data);
    jsonResponse(['success' => true, 'stats' => computeStorageStats($data)]);
}

function handleAddPages(): void
{
    $body = getJsonBody();
    $docId = (string)($body['documentId'] ?? '');
    $rawPages = $body['pages'] ?? [];
    if ($docId === '' || !is_array($rawPages) || count($rawPages) === 0) {
        jsonResponse(['success' => false, 'error' => 'Document ID and pages are required.'], 400);
    }

    $data = readData();
    $updatedDoc = null;
    foreach ($data['documents'] as &$doc) {
        if ($doc['id'] === $docId) {
            foreach ($rawPages as $p) {
                $origData = (string)($p['originalDataUrl'] ?? '');
                $procData = (string)($p['processedDataUrl'] ?? $origData);
                if ($origData === '' || $procData === '') {
                    continue;
                }
                $doc['pages'][] = [
                    'id' => generateId('pg'),
                    'originalFile' => saveDataUrlImage($origData, 'orig'),
                    'processedFile' => saveDataUrlImage($procData, 'proc'),
                    'filter' => (string)($p['filter'] ?? 'clear'),
                    'rotation' => (int)($p['rotation'] ?? 0),
                    'corners' => $p['corners'] ?? null,
                    'ocrText' => (string)($p['ocrText'] ?? '')
                ];
            }
            $doc['updatedAt'] = gmdate('c');
            $updatedDoc = $doc;
            break;
        }
    }
    unset($doc);

    if ($updatedDoc === null) {
        jsonResponse(['success' => false, 'error' => 'Document not found.'], 404);
    }
    writeData($data);
    jsonResponse(['success' => true, 'document' => $updatedDoc, 'stats' => computeStorageStats($data)]);
}

function handleUpdatePage(): void
{
    $body = getJsonBody();
    $docId = (string)($body['documentId'] ?? '');
    $pageId = (string)($body['pageId'] ?? '');
    if ($docId === '' || $pageId === '') {
        jsonResponse(['success' => false, 'error' => 'Document ID and page ID are required.'], 400);
    }

    $data = readData();
    $updatedDoc = null;
    foreach ($data['documents'] as &$doc) {
        if ($doc['id'] === $docId) {
            foreach ($doc['pages'] as &$page) {
                if ($page['id'] === $pageId) {
                    if (!empty($body['processedDataUrl'])) {
                        $oldProc = $page['processedFile'] ?? '';
                        $page['processedFile'] = saveDataUrlImage((string)$body['processedDataUrl'], 'proc');
                        if ($oldProc !== '' && $oldProc !== ($page['originalFile'] ?? '')) {
                            $oldPath = PAGES_DIR . DIRECTORY_SEPARATOR . basename($oldProc);
                            if (is_file($oldPath)) {
                                @unlink($oldPath);
                            }
                        }
                    }
                    if (!empty($body['originalDataUrl'])) {
                        $oldOrig = $page['originalFile'] ?? '';
                        $page['originalFile'] = saveDataUrlImage((string)$body['originalDataUrl'], 'orig');
                        if ($oldOrig !== '') {
                            $oldPath = PAGES_DIR . DIRECTORY_SEPARATOR . basename($oldOrig);
                            if (is_file($oldPath)) {
                                @unlink($oldPath);
                            }
                        }
                    }
                    if (isset($body['filter'])) {
                        $page['filter'] = (string)$body['filter'];
                    }
                    if (isset($body['rotation'])) {
                        $page['rotation'] = (int)$body['rotation'];
                    }
                    if (array_key_exists('corners', $body)) {
                        $page['corners'] = $body['corners'];
                    }
                    break;
                }
            }
            unset($page);
            $doc['updatedAt'] = gmdate('c');
            $updatedDoc = $doc;
            break;
        }
    }
    unset($doc);

    if ($updatedDoc === null) {
        jsonResponse(['success' => false, 'error' => 'Document or page not found.'], 404);
    }
    writeData($data);
    jsonResponse(['success' => true, 'document' => $updatedDoc, 'stats' => computeStorageStats($data)]);
}

function handleReorderPages(): void
{
    $body = getJsonBody();
    $docId = (string)($body['documentId'] ?? '');
    $pageIds = $body['pageIds'] ?? [];
    if ($docId === '' || !is_array($pageIds)) {
        jsonResponse(['success' => false, 'error' => 'Document ID and page order are required.'], 400);
    }

    $data = readData();
    $updatedDoc = null;
    foreach ($data['documents'] as &$doc) {
        if ($doc['id'] === $docId) {
            $map = [];
            foreach ($doc['pages'] as $p) {
                $map[$p['id']] = $p;
            }
            $reordered = [];
            foreach ($pageIds as $pid) {
                if (isset($map[$pid])) {
                    $reordered[] = $map[$pid];
                    unset($map[$pid]);
                }
            }
            foreach ($map as $leftover) {
                $reordered[] = $leftover;
            }
            $doc['pages'] = $reordered;
            $doc['updatedAt'] = gmdate('c');
            $updatedDoc = $doc;
            break;
        }
    }
    unset($doc);

    if ($updatedDoc === null) {
        jsonResponse(['success' => false, 'error' => 'Document not found.'], 404);
    }
    writeData($data);
    jsonResponse(['success' => true, 'document' => $updatedDoc]);
}

function handleDeletePage(): void
{
    $body = getJsonBody();
    $docId = (string)($body['documentId'] ?? '');
    $pageId = (string)($body['pageId'] ?? '');
    if ($docId === '' || $pageId === '') {
        jsonResponse(['success' => false, 'error' => 'Document ID and page ID are required.'], 400);
    }

    $data = readData();
    $updatedDoc = null;
    $docDeleted = false;
    foreach ($data['documents'] as $idx => &$doc) {
        if ($doc['id'] === $docId) {
            $newPages = [];
            foreach ($doc['pages'] as $p) {
                if ($p['id'] === $pageId) {
                    deletePageFiles($p);
                } else {
                    $newPages[] = $p;
                }
            }
            if (count($newPages) === 0) {
                array_splice($data['documents'], $idx, 1);
                $docDeleted = true;
            } else {
                $doc['pages'] = $newPages;
                $doc['updatedAt'] = gmdate('c');
                $updatedDoc = $doc;
            }
            break;
        }
    }
    unset($doc);

    writeData($data);
    jsonResponse([
        'success' => true,
        'documentDeleted' => $docDeleted,
        'document' => $updatedDoc,
        'stats' => computeStorageStats($data)
    ]);
}

function handleSaveOcr(): void
{
    $body = getJsonBody();
    $docId = (string)($body['documentId'] ?? '');
    $entries = $body['entries'] ?? []; // map of pageId => text
    if ($docId === '' || !is_array($entries)) {
        jsonResponse(['success' => false, 'error' => 'Document ID and OCR entries are required.'], 400);
    }

    $data = readData();
    $updatedDoc = null;
    foreach ($data['documents'] as &$doc) {
        if ($doc['id'] === $docId) {
            foreach ($doc['pages'] as &$p) {
                if (array_key_exists($p['id'], $entries)) {
                    $p['ocrText'] = (string)$entries[$p['id']];
                }
            }
            unset($p);
            $doc['updatedAt'] = gmdate('c');
            $updatedDoc = $doc;
            break;
        }
    }
    unset($doc);

    if ($updatedDoc === null) {
        jsonResponse(['success' => false, 'error' => 'Document not found.'], 404);
    }
    writeData($data);
    jsonResponse(['success' => true, 'document' => $updatedDoc]);
}

function clonePageFiles(array $page): array
{
    $newPage = $page;
    $newPage['id'] = generateId('pg');
    foreach (['originalFile' => 'orig', 'processedFile' => 'proc'] as $key => $prefix) {
        if (!empty($page[$key])) {
            $src = PAGES_DIR . DIRECTORY_SEPARATOR . basename((string)$page[$key]);
            if (is_file($src)) {
                $ext = pathinfo($src, PATHINFO_EXTENSION) ?: 'jpg';
                $destName = $prefix . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
                copy($src, PAGES_DIR . DIRECTORY_SEPARATOR . $destName);
                $newPage[$key] = $destName;
            }
        }
    }
    return $newPage;
}

function handleSplitDocument(): void
{
    $body = getJsonBody();
    $docId = (string)($body['documentId'] ?? '');
    $pageIds = $body['pageIds'] ?? [];
    $newName = trim((string)($body['newName'] ?? ''));
    $removeFromOriginal = !empty($body['removeFromOriginal']);

    if ($docId === '' || !is_array($pageIds) || count($pageIds) === 0) {
        jsonResponse(['success' => false, 'error' => 'Document ID and selected pages are required.'], 400);
    }

    $pageSet = array_flip($pageIds);
    $data = readData();
    $sourceDoc = null;
    $sourceIdx = -1;
    foreach ($data['documents'] as $idx => $doc) {
        if ($doc['id'] === $docId) {
            $sourceDoc = $doc;
            $sourceIdx = $idx;
            break;
        }
    }
    if ($sourceDoc === null) {
        jsonResponse(['success' => false, 'error' => 'Source document not found.'], 404);
    }

    $extractedPages = [];
    $remainingPages = [];
    foreach ($sourceDoc['pages'] as $p) {
        if (isset($pageSet[$p['id']])) {
            $extractedPages[] = $removeFromOriginal ? $p : clonePageFiles($p);
        } else {
            $remainingPages[] = $p;
        }
    }

    if (count($extractedPages) === 0) {
        jsonResponse(['success' => false, 'error' => 'No matching pages found to extract.'], 400);
    }

    $now = gmdate('c');
    $newDoc = [
        'id' => generateId('doc'),
        'name' => $newName !== '' ? $newName : ($sourceDoc['name'] . ' (Extracted)'),
        'folderId' => $sourceDoc['folderId'] ?? null,
        'createdAt' => $now,
        'updatedAt' => $now,
        'pages' => $extractedPages
    ];

    $sourceDeleted = false;
    if ($removeFromOriginal) {
        if (count($remainingPages) === 0) {
            array_splice($data['documents'], $sourceIdx, 1);
            $sourceDeleted = true;
        } else {
            $data['documents'][$sourceIdx]['pages'] = $remainingPages;
            $data['documents'][$sourceIdx]['updatedAt'] = $now;
        }
    }

    array_unshift($data['documents'], $newDoc);
    writeData($data);

    jsonResponse([
        'success' => true,
        'newDocument' => $newDoc,
        'sourceDeleted' => $sourceDeleted,
        'sourceDocument' => $sourceDeleted ? null : $data['documents'][$sourceIdx + 1],
        'stats' => computeStorageStats($data)
    ]);
}

function handleMergeDocuments(): void
{
    $body = getJsonBody();
    $docIds = $body['documentIds'] ?? [];
    $newName = trim((string)($body['newName'] ?? ''));
    $folderId = $body['folderId'] ?? null;
    if ($folderId === '' || $folderId === 'root') {
        $folderId = null;
    }

    if (!is_array($docIds) || count($docIds) < 2) {
        jsonResponse(['success' => false, 'error' => 'Select at least two documents to merge.'], 400);
    }

    $data = readData();
    $docMap = [];
    foreach ($data['documents'] as $d) {
        $docMap[$d['id']] = $d;
    }

    $mergedPages = [];
    foreach ($docIds as $did) {
        if (isset($docMap[$did])) {
            foreach ($docMap[$did]['pages'] as $p) {
                $mergedPages[] = clonePageFiles($p);
            }
        }
    }

    if (count($mergedPages) === 0) {
        jsonResponse(['success' => false, 'error' => 'No pages found in selected documents.'], 400);
    }

    $now = gmdate('c');
    $newDoc = [
        'id' => generateId('doc'),
        'name' => $newName !== '' ? $newName : ('Merged Scan ' . date('Y-m-d H:i')),
        'folderId' => $folderId,
        'createdAt' => $now,
        'updatedAt' => $now,
        'pages' => $mergedPages
    ];

    array_unshift($data['documents'], $newDoc);
    writeData($data);

    jsonResponse(['success' => true, 'document' => $newDoc, 'stats' => computeStorageStats($data)]);
}

function handleBackup(): void
{
    if (!class_exists('ZipArchive')) {
        jsonResponse(['success' => false, 'error' => 'PHP ZipArchive extension is not enabled.'], 500);
    }
    $data = readData();
    $tmpZip = tempnam(sys_get_temp_dir(), 'cs_backup_');
    $zip = new ZipArchive();
    if ($zip->open($tmpZip, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
        jsonResponse(['success' => false, 'error' => 'Failed to create backup archive.'], 500);
    }

    $zip->addFromString('data.json', json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

    $addedFiles = [];
    foreach ($data['documents'] as $doc) {
        foreach ($doc['pages'] ?? [] as $p) {
            foreach (['originalFile', 'processedFile'] as $key) {
                if (!empty($p[$key])) {
                    $fname = basename((string)$p[$key]);
                    if (!isset($addedFiles[$fname])) {
                        $full = PAGES_DIR . DIRECTORY_SEPARATOR . $fname;
                        if (is_file($full)) {
                            $zip->addFile($full, 'pages/' . $fname);
                            $addedFiles[$fname] = true;
                        }
                    }
                }
            }
        }
    }

    $zip->close();

    $downloadName = 'ClearScan_Backup_' . date('Y-m-d_His') . '.zip';
    header('Content-Type: application/zip');
    header('Content-Disposition: attachment; filename="' . $downloadName . '"');
    header('Content-Length: ' . filesize($tmpZip));
    readfile($tmpZip);
    @unlink($tmpZip);
    exit;
}

function handleRestore(): void
{
    if (!class_exists('ZipArchive')) {
        jsonResponse(['success' => false, 'error' => 'PHP ZipArchive extension is not enabled.'], 500);
    }
    if (empty($_FILES['backup']) || $_FILES['backup']['error'] !== UPLOAD_ERR_OK) {
        jsonResponse(['success' => false, 'error' => 'Please upload a valid backup ZIP file.'], 400);
    }
    $mode = ($_POST['mode'] ?? 'merge') === 'replace' ? 'replace' : 'merge';

    $zip = new ZipArchive();
    if ($zip->open($_FILES['backup']['tmp_name']) !== true) {
        jsonResponse(['success' => false, 'error' => 'Unable to open ZIP archive.'], 400);
    }

    $rawJson = $zip->getFromName('data.json');
    if ($rawJson === false) {
        $zip->close();
        jsonResponse(['success' => false, 'error' => 'Invalid ClearScan backup archive (missing data.json).'], 400);
    }

    $backupData = json_decode($rawJson, true);
    if (!is_array($backupData) || !isset($backupData['documents'])) {
        $zip->close();
        jsonResponse(['success' => false, 'error' => 'Corrupted backup metadata.'], 400);
    }

    $currentData = readData();

    if ($mode === 'replace') {
        // Delete existing files
        foreach ($currentData['documents'] as $doc) {
            foreach ($doc['pages'] ?? [] as $p) {
                deletePageFiles($p);
            }
        }
        $currentData = ['version' => 1, 'folders' => [], 'documents' => []];
    }

    // Map old folder IDs to new/existing folder IDs
    $folderIdMap = [];
    $existingFolderByName = [];
    foreach ($currentData['folders'] as $f) {
        $existingFolderByName[strtolower($f['name'])] = $f['id'];
    }

    foreach ($backupData['folders'] ?? [] as $bf) {
        $bName = trim((string)($bf['name'] ?? 'Folder'));
        $lower = strtolower($bName);
        if ($mode === 'merge' && isset($existingFolderByName[$lower])) {
            $folderIdMap[$bf['id']] = $existingFolderByName[$lower];
        } else {
            $newFid = generateId('fld');
            $folderIdMap[$bf['id']] = $newFid;
            $currentData['folders'][] = [
                'id' => $newFid,
                'name' => $bName,
                'createdAt' => $bf['createdAt'] ?? gmdate('c')
            ];
            $existingFolderByName[$lower] = $newFid;
        }
    }

    $restoredDocs = 0;
    foreach ($backupData['documents'] ?? [] as $bdoc) {
        $newPages = [];
        foreach ($bdoc['pages'] ?? [] as $bp) {
            $newPage = [
                'id' => generateId('pg'),
                'originalFile' => '',
                'processedFile' => '',
                'filter' => $bp['filter'] ?? 'clear',
                'rotation' => (int)($bp['rotation'] ?? 0),
                'corners' => $bp['corners'] ?? null,
                'ocrText' => (string)($bp['ocrText'] ?? '')
            ];
            foreach (['originalFile' => 'orig', 'processedFile' => 'proc'] as $key => $prefix) {
                if (!empty($bp[$key])) {
                    $fname = basename((string)$bp[$key]);
                    $content = $zip->getFromName('pages/' . $fname);
                    if ($content !== false) {
                        $ext = pathinfo($fname, PATHINFO_EXTENSION) ?: 'jpg';
                        $destName = $prefix . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
                        file_put_contents(PAGES_DIR . DIRECTORY_SEPARATOR . $destName, $content);
                        $newPage[$key] = $destName;
                    }
                }
            }
            if ($newPage['processedFile'] === '' && $newPage['originalFile'] !== '') {
                $newPage['processedFile'] = $newPage['originalFile'];
            }
            if ($newPage['originalFile'] === '' && $newPage['processedFile'] !== '') {
                $newPage['originalFile'] = $newPage['processedFile'];
            }
            if ($newPage['processedFile'] !== '') {
                $newPages[] = $newPage;
            }
        }
        if (count($newPages) > 0) {
            $mappedFolder = null;
            if (!empty($bdoc['folderId']) && isset($folderIdMap[$bdoc['folderId']])) {
                $mappedFolder = $folderIdMap[$bdoc['folderId']];
            }
            $currentData['documents'][] = [
                'id' => generateId('doc'),
                'name' => (string)($bdoc['name'] ?? 'Restored Document'),
                'folderId' => $mappedFolder,
                'createdAt' => $bdoc['createdAt'] ?? gmdate('c'),
                'updatedAt' => $bdoc['updatedAt'] ?? gmdate('c'),
                'pages' => $newPages
            ];
            $restoredDocs++;
        }
    }

    $zip->close();
    writeData($currentData);

    jsonResponse([
        'success' => true,
        'restoredDocuments' => $restoredDocs,
        'folders' => $currentData['folders'],
        'documents' => $currentData['documents'],
        'stats' => computeStorageStats($currentData)
    ]);
}

function handleTranslate(): void
{
    $body = getJsonBody();
    $text = trim((string)($body['text'] ?? ''));
    $targetLang = trim((string)($body['targetLang'] ?? ''));

    $allowed = ['en', 'zh-CN', 'zh-TW', 'ms', 'ja', 'ko', 'es', 'fr', 'de'];
    if ($text === '') {
        jsonResponse(['success' => true, 'translatedText' => '']);
    }
    if (!in_array($targetLang, $allowed, true)) {
        jsonResponse(['success' => false, 'error' => 'Unsupported target language.'], 400);
    }

    // Split long text into chunks <= 3500 chars by lines to preserve formatting
    $lines = preg_split("/\r\n|\n|\r/", $text);
    $chunks = [];
    $current = '';
    foreach ($lines as $line) {
        if (strlen($current) + strlen($line) + 1 > 3500 && $current !== '') {
            $chunks[] = $current;
            $current = $line;
        } else {
            $current = $current === '' ? $line : ($current . "\n" . $line);
        }
    }
    if ($current !== '') {
        $chunks[] = $current;
    }

    $translatedParts = [];
    foreach ($chunks as $chunk) {
        $url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl='
            . rawurlencode($targetLang) . '&dt=t&q=' . rawurlencode($chunk);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 12,
            CURLOPT_SSL_VERIFYPEER => false,
            CURLOPT_USERAGENT => 'Mozilla/5.0'
        ]);
        $raw = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlErr = curl_error($ch);
        curl_close($ch);

        if ($raw === false || $httpCode !== 200) {
            jsonResponse(['success' => false, 'error' => 'Translation service unavailable: ' . ($curlErr ?: "HTTP $httpCode")], 502);
        }

        $decoded = json_decode($raw, true);
        if (!is_array($decoded) || !isset($decoded[0]) || !is_array($decoded[0])) {
            jsonResponse(['success' => false, 'error' => 'Invalid translation response.'], 502);
        }
        $part = '';
        foreach ($decoded[0] as $seg) {
            if (is_array($seg) && isset($seg[0])) {
                $part .= $seg[0];
            }
        }
        $translatedParts[] = $part;
    }

    jsonResponse([
        'success' => true,
        'translatedText' => implode("\n", $translatedParts)
    ]);
}
