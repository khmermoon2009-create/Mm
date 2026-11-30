import type { ModItem } from '../types/mod';

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1).replace(/\.0$/, '')} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')} GB`;
}

/**
 * Checks whether a byte slice starts with a valid ZIP signature:
 * - PK\x03\x04 (local file header)
 * - PK\x05\x06 (empty archive EOCD)
 * - PK\x07\x08 (spanned archive)
 */
export function isZipMagicBytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 4) return false;
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false;
  const third = bytes[2];
  const fourth = bytes[3];
  return (
    (third === 0x03 && fourth === 0x04) ||
    (third === 0x05 && fourth === 0x06) ||
    (third === 0x07 && fourth === 0x08)
  );
}

export interface ZipInspectionResult {
  valid: boolean;
  entryCount: number;
  entriesPreview: string[];
}

/**
 * Reads ZIP Central Directory headers safely without inflating compressed data
 * (immune to zip bombs) to count archive entries and preview filenames.
 */
export function inspectZipCentralDirectory(bytes: Uint8Array, maxPreview = 8): ZipInspectionResult {
  if (!isZipMagicBytes(bytes)) {
    return { valid: false, entryCount: 0, entriesPreview: [] };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Search backwards from end for End of Central Directory signature 0x06054b50
  const minEocdSize = 22;
  const maxCommentLen = 65535;
  const searchStart = Math.max(0, bytes.length - minEocdSize - maxCommentLen);

  let eocdOffset = -1;
  for (let i = bytes.length - minEocdSize; i >= searchStart; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    // Valid PK magic bytes but no EOCD found (truncated or unusual)
    return { valid: false, entryCount: 0, entriesPreview: [] };
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (cdOffset + cdSize > bytes.length) {
    return { valid: false, entryCount: 0, entriesPreview: [] };
  }

  const entriesPreview: string[] = [];
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let cursor = cdOffset;
  let parsedCount = 0;

  while (cursor + 46 <= cdOffset + cdSize && parsedCount < totalEntries && parsedCount < 2000) {
    // Central file header signature 0x02014b50
    if (
      bytes[cursor] !== 0x50 ||
      bytes[cursor + 1] !== 0x4b ||
      bytes[cursor + 2] !== 0x01 ||
      bytes[cursor + 3] !== 0x02
    ) {
      break;
    }

    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > bytes.length) break;

    if (entriesPreview.length < maxPreview) {
      const entryName = decoder.decode(bytes.subarray(nameStart, nameEnd));
      if (entryName && !entryName.endsWith('/')) {
        entriesPreview.push(entryName);
      }
    }

    parsedCount++;
    cursor = nameEnd + extraLen + commentLen;
  }

  return {
    valid: true,
    entryCount: totalEntries,
    entriesPreview,
  };
}

export function sanitizeZipFilename(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() || 'package.zip';
  const stripped = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.+/g, '.').replace(/^\.+/, '');
  const withoutZip = stripped.replace(/\.zip$/i, '');
  const safeStem = (withoutZip || 'mod_package').slice(0, 80);
  return `${safeStem}.zip`;
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isValidDownloadTarget(downloadUrl: string, hasZipFile: boolean): boolean {
  if (hasZipFile) return true;
  if (!downloadUrl) return false;
  if (downloadUrl.startsWith('/api/mods/') && downloadUrl.endsWith('/download')) return true;
  return isSafeHttpUrl(downloadUrl);
}

export function getYouTubeId(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return null;
  } catch {
    return null;
  }
  const regExp = /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
  const match = url.match(regExp);
  return match && match[2].length === 11 ? match[2] : null;
}

export function timeAgo(ts: number, now = Date.now()): string {
  if (!ts) return '';
  const diff = Math.max(0, Math.floor((now - ts) / 1000));
  if (diff < 60) return `${diff}s ago`;
  const mins = Math.floor(diff / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  const years = Math.floor(months / 12);
  return `${years}y ago`;
}

export function filterModsByCategory(mods: ModItem[], category: string): ModItem[] {
  if (!category || category === 'all') return mods;
  return mods.filter((m) => m.category === category);
}

export interface ModValidationInput {
  title?: string;
  game?: string;
  category?: string;
  desc?: string;
  downloadUrl?: string;
  hasZipFile?: boolean;
  youtubeUrl?: string;
}

export function validateModInput(input: ModValidationInput): { ok: boolean; error?: string } {
  if (!input.title || !input.title.trim()) return { ok: false, error: 'Mod title is required.' };
  if (!input.game || !input.game.trim()) return { ok: false, error: 'Game name is required.' };
  if (!input.category || !input.category.trim()) return { ok: false, error: 'Category is required.' };
  if (!input.desc || !input.desc.trim()) return { ok: false, error: 'Description is required.' };
  if (!isValidDownloadTarget(input.downloadUrl || '', Boolean(input.hasZipFile))) {
    return { ok: false, error: 'Provide a valid .zip upload or an http(s) download URL.' };
  }
  if (input.youtubeUrl && input.youtubeUrl.trim() !== '' && !getYouTubeId(input.youtubeUrl.trim())) {
    return { ok: false, error: 'YouTube link must be a valid youtube.com or youtu.be URL.' };
  }
  return { ok: true };
}

export function getFlagEmoji(countryCode: string | undefined): string {
  if (!countryCode || countryCode.length !== 2 || countryCode === 'UN') return '🌐';
  const codePoints = countryCode
    .toUpperCase()
    .split('')
    .map((char) => 127397 + char.charCodeAt(0));
  return String.fromCodePoint(...codePoints);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipBuildEntry {
  name: string;
  data: Uint8Array;
}

/**
 * Builds a standards-compliant uncompressed ZIP archive with valid CRC32 checksums.
 */
export function buildZipArchive(entries: ZipBuildEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBytes = encoder.encode(cleanName);
    const dataBytes = entry.data;
    const sum = crc32(dataBytes);

    const localHeader = new Uint8Array(30);
    const lhView = new DataView(localHeader.buffer);
    lhView.setUint32(0, 0x04034b50, true);
    lhView.setUint16(4, 20, true); // version needed
    lhView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lhView.setUint16(8, 0, true); // store (no compression)
    lhView.setUint32(14, sum, true);
    lhView.setUint32(18, dataBytes.length, true);
    lhView.setUint32(22, dataBytes.length, true);
    lhView.setUint16(26, nameBytes.length, true);

    localParts.push(localHeader, nameBytes, dataBytes);

    const cdHeader = new Uint8Array(46);
    const cdView = new DataView(cdHeader.buffer);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 20, true);
    cdView.setUint16(6, 20, true);
    cdView.setUint16(8, 0x0800, true);
    cdView.setUint16(10, 0, true);
    cdView.setUint32(16, sum, true);
    cdView.setUint32(20, dataBytes.length, true);
    cdView.setUint32(24, dataBytes.length, true);
    cdView.setUint16(28, nameBytes.length, true);
    cdView.setUint32(42, offset, true);

    cdParts.push(cdHeader, nameBytes);
    offset += localHeader.length + nameBytes.length + dataBytes.length;
  }

  let cdTotalLen = 0;
  for (const p of cdParts) cdTotalLen += p.length;

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, cdTotalLen, true);
  eocdView.setUint32(16, offset, true);

  const totalSize = offset + cdTotalLen + eocd.length;
  const result = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of [...localParts, ...cdParts, eocd]) {
    result.set(part, cursor);
    cursor += part.length;
  }
  return result;
}

