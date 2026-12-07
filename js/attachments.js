/**
 * Attachment helpers: File System Access API + IndexedDB blob fallback
 */

import { uid, putBlob, getBlob, deleteBlob, putHandle, getHandle, deleteHandle } from './db.js';

export function supportsFileSystemAccess() {
  return typeof window !== 'undefined' && 'showOpenFilePicker' in window;
}

export async function pickLocalFileAsHandle() {
  if (!supportsFileSystemAccess()) {
    throw new Error('NO_FS_ACCESS');
  }
  const [handle] = await window.showOpenFilePicker({
    multiple: false,
    types: [
      {
        description: '文件',
        accept: {
          'application/pdf': ['.pdf'],
          'application/epub+zip': ['.epub'],
          'text/plain': ['.txt', '.md'],
          'application/msword': ['.doc'],
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
          'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'],
        },
      },
    ],
  });
  const file = await handle.getFile();
  const handleId = uid('h');
  await putHandle(handleId, handle, { name: file.name });
  return {
    id: uid('a'),
    kind: 'fsHandle',
    handleId,
    name: file.name,
    mime: file.type || guessMime(file.name),
    size: file.size,
    addedAt: new Date().toISOString(),
  };
}

/**
 * Fallback: user picks file via <input type=file>, store copy in IndexedDB.
 */
export async function storeFileCopy(file) {
  const blobId = uid('b');
  await putBlob(blobId, file, { name: file.name, mime: file.type || guessMime(file.name) });
  return {
    id: uid('a'),
    kind: 'idbCopy',
    blobId,
    name: file.name,
    mime: file.type || guessMime(file.name),
    size: file.size,
    addedAt: new Date().toISOString(),
    onDeviceOnly: true,
  };
}

export function makeUrlAttachment(url, name = '') {
  return {
    id: uid('a'),
    kind: 'url',
    url: url.trim(),
    name: name.trim() || url.trim(),
    addedAt: new Date().toISOString(),
  };
}

/**
 * Resolve attachment to a blob URL or external URL for viewing.
 * Returns { url, revoke, name, mime, sourceLabel }
 */
export async function openAttachment(att) {
  if (!att) throw new Error('沒有附件');

  if (att.kind === 'url') {
    return {
      url: att.url,
      revoke: () => {},
      name: att.name,
      mime: '',
      sourceLabel: '外部連結',
      external: true,
    };
  }

  if (att.kind === 'fsHandle') {
    const rec = await getHandle(att.handleId);
    if (!rec?.handle) throw new Error('搵唔到本機檔案連結，請重新揀檔');
    let handle = rec.handle;
    // Permission may need re-request
    const opts = { mode: 'read' };
    if ((await handle.queryPermission?.(opts)) !== 'granted') {
      const perm = await handle.requestPermission?.(opts);
      if (perm !== 'granted') throw new Error('未獲准讀取本機檔案');
    }
    const file = await handle.getFile();
    const url = URL.createObjectURL(file);
    return {
      url,
      revoke: () => URL.revokeObjectURL(url),
      name: file.name,
      mime: file.type || att.mime,
      sourceLabel: '本機檔案（唔會上載）',
      external: false,
    };
  }

  if (att.kind === 'idbCopy') {
    const rec = await getBlob(att.blobId);
    if (!rec?.blob) throw new Error('裝置內副本唔見咗');
    const url = URL.createObjectURL(rec.blob);
    return {
      url,
      revoke: () => URL.revokeObjectURL(url),
      name: rec.name || att.name,
      mime: rec.mime || att.mime,
      sourceLabel: '裝置內副本（只存呢部裝置，唔會上載到伺服器）',
      external: false,
    };
  }

  if (att.kind === 'brokenFs') {
    throw new Error(att.note || '本機連結已失效，請重新加入檔案');
  }

  throw new Error('未知附件類型');
}

export async function removeAttachmentStorage(att) {
  if (!att) return;
  if (att.blobId) await deleteBlob(att.blobId);
  if (att.handleId) await deleteHandle(att.handleId);
}

function guessMime(name) {
  const n = (name || '').toLowerCase();
  if (n.endsWith('.pdf')) return 'application/pdf';
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
  if (n.endsWith('.webp')) return 'image/webp';
  if (n.endsWith('.gif')) return 'image/gif';
  if (n.endsWith('.txt')) return 'text/plain';
  if (n.endsWith('.md')) return 'text/markdown';
  if (n.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  return 'application/octet-stream';
}

export function isPdf(att, mime) {
  const m = mime || att?.mime || '';
  const n = (att?.name || '').toLowerCase();
  return m.includes('pdf') || n.endsWith('.pdf');
}

export function isImage(att, mime) {
  const m = mime || att?.mime || '';
  return m.startsWith('image/');
}

export function formatBytes(n) {
  if (n == null || isNaN(n)) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
