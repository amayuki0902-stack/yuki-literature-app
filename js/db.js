/**
 * IndexedDB layer for 論文ノート♡
 * Stores: entries metadata, attachment blobs, optional FS handles, settings
 */

const DB_NAME = 'yuki-literature-app';
const DB_VERSION = 1;

const STORE_ENTRIES = 'entries';
const STORE_BLOBS = 'attachmentBlobs';
const STORE_HANDLES = 'fileHandles';
const STORE_META = 'meta';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        const store = db.createObjectStore(STORE_ENTRIES, { keyPath: 'id' });
        store.createIndex('by_type', 'type', { unique: false });
        store.createIndex('by_status', 'status', { unique: false });
        store.createIndex('by_updated', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_HANDLES)) {
        db.createObjectStore(STORE_HANDLES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('aborted'));
  });
}

let _db;

export async function getDb() {
  if (_db) return _db;
  _db = await openDb();
  return _db;
}

export function uid(prefix = 'e') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export async function getAllEntries() {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE_ENTRIES, 'readonly').objectStore(STORE_ENTRIES).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function getEntry(id) {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE_ENTRIES, 'readonly').objectStore(STORE_ENTRIES).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveEntry(entry) {
  const db = await getDb();
  const now = new Date().toISOString();
  const record = {
    ...entry,
    id: entry.id || uid('e'),
    createdAt: entry.createdAt || now,
    updatedAt: now,
  };
  const tx = db.transaction(STORE_ENTRIES, 'readwrite');
  tx.objectStore(STORE_ENTRIES).put(record);
  await txDone(tx);
  return record;
}

export async function deleteEntry(id) {
  const db = await getDb();
  const entry = await getEntry(id);
  if (entry?.attachments?.length) {
    for (const att of entry.attachments) {
      if (att.blobId) await deleteBlob(att.blobId);
      if (att.handleId) await deleteHandle(att.handleId);
    }
  }
  const tx = db.transaction(STORE_ENTRIES, 'readwrite');
  tx.objectStore(STORE_ENTRIES).delete(id);
  await txDone(tx);
}

export async function putBlob(blobId, blob, meta = {}) {
  const db = await getDb();
  const record = {
    id: blobId,
    blob,
    name: meta.name || 'file',
    mime: meta.mime || blob.type || 'application/octet-stream',
    size: blob.size,
    savedAt: new Date().toISOString(),
  };
  const tx = db.transaction(STORE_BLOBS, 'readwrite');
  tx.objectStore(STORE_BLOBS).put(record);
  await txDone(tx);
  return record;
}

export async function getBlob(blobId) {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE_BLOBS, 'readonly').objectStore(STORE_BLOBS).get(blobId);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteBlob(blobId) {
  const db = await getDb();
  const tx = db.transaction(STORE_BLOBS, 'readwrite');
  tx.objectStore(STORE_BLOBS).delete(blobId);
  await txDone(tx);
}

export async function putHandle(handleId, handle, meta = {}) {
  const db = await getDb();
  const record = { id: handleId, handle, name: meta.name || handle.name, savedAt: new Date().toISOString() };
  const tx = db.transaction(STORE_HANDLES, 'readwrite');
  tx.objectStore(STORE_HANDLES).put(record);
  await txDone(tx);
  return record;
}

export async function getHandle(handleId) {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE_HANDLES, 'readonly').objectStore(STORE_HANDLES).get(handleId);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteHandle(handleId) {
  const db = await getDb();
  const tx = db.transaction(STORE_HANDLES, 'readwrite');
  tx.objectStore(STORE_HANDLES).delete(handleId);
  await txDone(tx);
}

export async function getMeta(key, fallback = null) {
  const db = await getDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE_META, 'readonly').objectStore(STORE_META).get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : fallback);
    req.onerror = () => reject(req.error);
  });
}

export async function setMeta(key, value) {
  const db = await getDb();
  const tx = db.transaction(STORE_META, 'readwrite');
  tx.objectStore(STORE_META).put({ key, value });
  await txDone(tx);
}

/**
 * Collect unique tags / theories across all entries.
 */
export async function collectFacets() {
  const entries = await getAllEntries();
  const tags = new Set();
  const theories = new Set();
  for (const e of entries) {
    (e.tags || []).forEach((t) => tags.add(t));
    (e.theories || []).forEach((t) => theories.add(t));
  }
  return {
    tags: [...tags].sort((a, b) => a.localeCompare(b, 'zh-Hant')),
    theories: [...theories].sort((a, b) => a.localeCompare(b, 'zh-Hant')),
  };
}

/**
 * Export metadata (+ optional attachment blobs as base64).
 * File System Access handles cannot be exported.
 */
export async function exportBackup({ includeBlobs = false } = {}) {
  const entries = await getAllEntries();
  const backup = {
    app: '論文ノート♡',
    version: 1,
    exportedAt: new Date().toISOString(),
    includeBlobs,
    entries: JSON.parse(JSON.stringify(entries)),
    blobs: {},
  };

  // Strip non-serialisable handle refs from attachments in export copy
  for (const e of backup.entries) {
    if (!e.attachments) continue;
    e.attachments = e.attachments.map((a) => {
      const copy = { ...a };
      // Keep handleId note but handle itself isn't in entries store
      if (copy.kind === 'fsHandle') {
        copy.exportNote = '本機檔案連結無法匯出；到新裝置請重新揀檔或改用裝置內副本。';
      }
      return copy;
    });
  }

  if (includeBlobs) {
    for (const e of entries) {
      for (const a of e.attachments || []) {
        if (!a.blobId || backup.blobs[a.blobId]) continue;
        const rec = await getBlob(a.blobId);
        if (!rec?.blob) continue;
        const buf = await rec.blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        backup.blobs[a.blobId] = {
          name: rec.name,
          mime: rec.mime,
          size: rec.size,
          base64: btoa(binary),
        };
      }
    }
  }

  return backup;
}

/**
 * Import backup. mode: 'merge' | 'replace'
 */
export async function importBackup(backup, { mode = 'merge' } = {}) {
  if (!backup || !Array.isArray(backup.entries)) {
    throw new Error('備份格式唔正確');
  }

  if (mode === 'replace') {
    const existing = await getAllEntries();
    for (const e of existing) {
      await deleteEntry(e.id);
    }
  }

  const idMap = {}; // old blobId -> new if collision in merge? keep same ids if possible

  if (backup.blobs && typeof backup.blobs === 'object') {
    for (const [blobId, info] of Object.entries(backup.blobs)) {
      const binary = atob(info.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const blob = new Blob([bytes], { type: info.mime || 'application/octet-stream' });
      await putBlob(blobId, blob, { name: info.name, mime: info.mime });
      idMap[blobId] = blobId;
    }
  }

  let count = 0;
  for (const raw of backup.entries) {
    const entry = { ...raw };
    // On merge, if id exists, overwrite that id (upsert)
    entry.attachments = (entry.attachments || []).map((a) => {
      const copy = { ...a };
      // Drop fs handles on import — they won't work on another device
      if (copy.kind === 'fsHandle') {
        return {
          ...copy,
          kind: 'brokenFs',
          handleId: undefined,
          note: '匯入後本機連結已失效，請重新加入檔案',
        };
      }
      return copy;
    });
    await saveEntry(entry);
    count += 1;
  }
  return { count };
}
