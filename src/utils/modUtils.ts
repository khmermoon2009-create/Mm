import type { DeviceActionLedger, ModItem } from '../types/mod';

export const MAX_ZIP_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB
export const FAST_RAW_UPLOAD_THRESHOLD_BYTES = 8 * 1024 * 1024; // 8 MB single-shot threshold
export const DEFAULT_ZIP_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB chunks for parallel upload

export interface ZipChunkDescriptor {
  index: number;
  start: number;
  end: number;
}

export interface ZipUploadPlan {
  mode: 'raw' | 'chunked';
  chunkSize: number;
  totalChunks: number;
  chunks: ZipChunkDescriptor[];
}

export function planZipUploadChunks(
  fileSize: number,
  chunkSize = DEFAULT_ZIP_CHUNK_BYTES
): ZipUploadPlan {
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    return { mode: 'raw', chunkSize, totalChunks: 0, chunks: [] };
  }
  if (fileSize <= FAST_RAW_UPLOAD_THRESHOLD_BYTES) {
    return {
      mode: 'raw',
      chunkSize: fileSize,
      totalChunks: 1,
      chunks: [{ index: 0, start: 0, end: fileSize }],
    };
  }
  const safeChunk = Math.max(512 * 1024, Math.min(chunkSize, FAST_RAW_UPLOAD_THRESHOLD_BYTES));
  const totalChunks = Math.ceil(fileSize / safeChunk);
  const chunks: ZipChunkDescriptor[] = [];
  for (let i = 0; i < totalChunks; i++) {
    const start = i * safeChunk;
    const end = Math.min(fileSize, start + safeChunk);
    chunks.push({ index: i, start, end });
  }
  return { mode: 'chunked', chunkSize: safeChunk, totalChunks, chunks };
}

export function formatUploadSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 KB/s';
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  const kb = bytesPerSec / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB/s`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB/s`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB/s`;
}

export function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  const rounded = Math.ceil(seconds);
  if (rounded < 60) return `${rounded}s`;
  const mins = Math.floor(rounded / 60);
  const remSec = rounded % 60;
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

export function deriveModTitleFromZipName(filename: string): string {
  const base = (filename.split(/[\\/]/).pop() || '')
    .replace(/\.zip$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return 'Mod Package';
  return base
    .split(' ')
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

/**
 * Computes SHA-256 over up to the first 4 MB of a file (matching VaultDrop Pro's instant hash preview).
 */
export async function computeFastFileSha256(file: Blob): Promise<string> {
  try {
    if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
      return '';
    }
    const slice = file.slice(0, 4 * 1024 * 1024);
    const buffer = await slice.arrayBuffer();
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

export function createEmptyDeviceLedger(): DeviceActionLedger {
  return {
    visitedDevices: [],
    downloadedByDevice: {},
    lovedByDevice: {},
    ratedByDevice: {},
  };
}

export function ensureDeviceLedger(ledger?: Partial<DeviceActionLedger> | null): DeviceActionLedger {
  return {
    visitedDevices: Array.isArray(ledger?.visitedDevices) ? ledger.visitedDevices : [],
    downloadedByDevice:
      ledger?.downloadedByDevice && typeof ledger.downloadedByDevice === 'object'
        ? ledger.downloadedByDevice
        : {},
    lovedByDevice:
      ledger?.lovedByDevice && typeof ledger.lovedByDevice === 'object' ? ledger.lovedByDevice : {},
    ratedByDevice:
      ledger?.ratedByDevice && typeof ledger.ratedByDevice === 'object' ? ledger.ratedByDevice : {},
  };
}

/**
 * Ensures 1 device increments Total Visits at most once per reset cycle.
 */
export function recordUniqueDeviceVisit(
  ledger: DeviceActionLedger,
  deviceKey: string
): boolean {
  const cleanKey = deviceKey.trim();
  if (!cleanKey) return false;
  if (ledger.visitedDevices.includes(cleanKey)) {
    return false;
  }
  ledger.visitedDevices.push(cleanKey);
  if (ledger.visitedDevices.length > 50_000) {
    ledger.visitedDevices = ledger.visitedDevices.slice(-50_000);
  }
  return true;
}

/**
 * Ensures 1 device increments Download, Love, or Rating at most once per modId per reset cycle.
 */
export function recordUniqueDeviceModAction(
  ledger: DeviceActionLedger,
  actionType: 'download' | 'love' | 'rating',
  deviceKey: string,
  modId: string
): boolean {
  const cleanKey = deviceKey.trim();
  const cleanMod = String(modId).trim();
  if (!cleanKey || !cleanMod) return false;

  const map =
    actionType === 'download'
      ? ledger.downloadedByDevice
      : actionType === 'love'
      ? ledger.lovedByDevice
      : ledger.ratedByDevice;

  const list = Array.isArray(map[cleanKey]) ? map[cleanKey] : [];
  if (list.includes(cleanMod)) {
    return false;
  }
  map[cleanKey] = [...list, cleanMod];
  return true;
}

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

export interface ZipEocdLocation {
  eocdOffsetInBuffer: number;
  totalEntries: number;
  cdSize: number;
  cdOffset: number;
}

export function findZipEocd(tailBytes: Uint8Array): ZipEocdLocation | null {
  const minEocdSize = 22;
  if (!tailBytes || tailBytes.length < minEocdSize) return null;
  const maxCommentLen = 65535;
  const searchStart = Math.max(0, tailBytes.length - minEocdSize - maxCommentLen);

  let eocdOffset = -1;
  for (let i = tailBytes.length - minEocdSize; i >= searchStart; i--) {
    if (
      tailBytes[i] === 0x50 &&
      tailBytes[i + 1] === 0x4b &&
      tailBytes[i + 2] === 0x05 &&
      tailBytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) return null;

  const view = new DataView(tailBytes.buffer, tailBytes.byteOffset, tailBytes.byteLength);
  return {
    eocdOffsetInBuffer: eocdOffset,
    totalEntries: view.getUint16(eocdOffset + 10, true),
    cdSize: view.getUint32(eocdOffset + 12, true),
    cdOffset: view.getUint32(eocdOffset + 16, true),
  };
}

export function parseCentralDirectoryEntries(
  cdBytes: Uint8Array,
  totalEntries: number,
  maxPreview = 8
): string[] {
  const entriesPreview: string[] = [];
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const view = new DataView(cdBytes.buffer, cdBytes.byteOffset, cdBytes.byteLength);
  let cursor = 0;
  let parsedCount = 0;

  while (cursor + 46 <= cdBytes.length && parsedCount < totalEntries && parsedCount < 2000) {
    if (
      cdBytes[cursor] !== 0x50 ||
      cdBytes[cursor + 1] !== 0x4b ||
      cdBytes[cursor + 2] !== 0x01 ||
      cdBytes[cursor + 3] !== 0x02
    ) {
      break;
    }

    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > cdBytes.length) break;

    if (entriesPreview.length < maxPreview) {
      const entryName = decoder.decode(cdBytes.subarray(nameStart, nameEnd));
      if (entryName && !entryName.endsWith('/')) {
        entriesPreview.push(entryName);
      }
    }

    parsedCount++;
    cursor = nameEnd + extraLen + commentLen;
  }

  return entriesPreview;
}

/**
 * Reads ZIP Central Directory headers safely without inflating compressed data
 * (immune to zip bombs) to count archive entries and preview filenames.
 */
export function inspectZipCentralDirectory(bytes: Uint8Array, maxPreview = 8): ZipInspectionResult {
  if (!isZipMagicBytes(bytes)) {
    return { valid: false, entryCount: 0, entriesPreview: [] };
  }

  const eocd = findZipEocd(bytes);
  if (!eocd) {
    return { valid: false, entryCount: 0, entriesPreview: [] };
  }

  if (eocd.cdOffset + eocd.cdSize > bytes.length) {
    return { valid: false, entryCount: 0, entriesPreview: [] };
  }

  const cdSlice = bytes.subarray(eocd.cdOffset, eocd.cdOffset + eocd.cdSize);
  const entriesPreview = parseCentralDirectoryEntries(cdSlice, eocd.totalEntries, maxPreview);

  return {
    valid: true,
    entryCount: eocd.totalEntries,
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
