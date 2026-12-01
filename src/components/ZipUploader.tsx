import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileArchive,
  Gauge,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type { ZipPackageMeta } from '../types/mod';
import { uploadZipWithProgress } from '../services/api';
import type { ZipUploadProgress } from '../services/api';
import {
  MAX_ZIP_UPLOAD_BYTES,
  formatEta,
  formatFileSize,
  formatUploadSpeed,
  isZipMagicBytes,
} from '../utils/modUtils';

interface ZipUploaderProps {
  token: string;
  value: ZipPackageMeta | null;
  onChange: (zipFile: ZipPackageMeta | null) => void;
}

export function ZipUploader({ token, value, onChange }: ZipUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [activeFileName, setActiveFileName] = useState('');
  const [progressInfo, setProgressInfo] = useState<ZipUploadProgress>({
    percent: 0,
    loadedBytes: 0,
    totalBytes: 0,
    speedBps: 0,
    etaSec: 0,
    stage: 'uploading',
  });
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setError(null);

    if (!file.name.toLowerCase().endsWith('.zip')) {
      setError('Please select a valid .zip archive file.');
      return;
    }

    if (file.size > MAX_ZIP_UPLOAD_BYTES) {
      setError('Archive exceeds the 1 GB maximum file size.');
      return;
    }

    if (file.size < 22) {
      setError('File is too small to be a valid .zip archive.');
      return;
    }

    try {
      const headerBuffer = await file.slice(0, 4).arrayBuffer();
      const headerBytes = new Uint8Array(headerBuffer);
      if (!isZipMagicBytes(headerBytes)) {
        setError('Invalid file header. Only genuine .zip archives are accepted.');
        return;
      }
    } catch {
      setError('Could not read the selected file.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setActiveFileName(file.name);
    setUploading(true);
    setProgressInfo({
      percent: 0,
      loadedBytes: 0,
      totalBytes: file.size,
      speedBps: 0,
      etaSec: 0,
      stage: 'hashing',
    });

    const res = await uploadZipWithProgress(
      token,
      file,
      (info) => {
        setProgressInfo(info);
      },
      { signal: controller.signal }
    );

    if (abortRef.current === controller) {
      abortRef.current = null;
    }
    setUploading(false);

    if (res.aborted) {
      setError('Upload cancelled.');
      return;
    }

    if (!res.ok || !res.zipFile) {
      setError(res.error || 'Failed to upload .zip file.');
      return;
    }

    onChange(res.zipFile);
  }

  function handleCancelUpload() {
    abortRef.current?.abort();
  }

  const stageLabel =
    progressInfo.stage === 'hashing'
      ? 'Verifying SHA-256 & header...'
      : progressInfo.stage === 'finalizing'
      ? 'Finalizing .zip archive...'
      : 'Turbo binary upload...';

  return (
    <div className="space-y-2.5">
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        aria-label="Upload .zip file"
        data-testid="zip-file-input"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = '';
        }}
      />

      {value && !uploading ? (
        <div
          data-testid="uploaded-zip-card"
          className="rounded-lg border border-emerald-500/40 bg-emerald-950/20 p-3.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                <FileArchive className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <p className="font-mono-tabular truncate text-sm font-bold text-[var(--text-main)]">
                    {value.originalName}
                  </p>
                </div>
                <p className="font-mono-tabular mt-0.5 text-xs text-[var(--text-muted)]">
                  {value.sizeFormatted} ({value.sizeBytes.toLocaleString()} bytes) ·{' '}
                  {value.entryCount} {value.entryCount === 1 ? 'file' : 'files'} inside archive
                </p>
                {value.sha256 && (
                  <p className="font-mono-tabular mt-1 flex items-center gap-1.5 truncate text-[11px] text-emerald-400/90">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">SHA-256: {value.sha256}</span>
                  </p>
                )}
                {value.entriesPreview.length > 0 && (
                  <p className="font-mono-tabular mt-1 truncate text-[11px] text-[var(--text-muted)]">
                    {value.entriesPreview.slice(0, 4).join(' · ')}
                    {value.entryCount > 4 ? ` · +${value.entryCount - 4} more` : ''}
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={uploading}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-color)] px-3 py-1.5 text-xs font-semibold text-[var(--text-main)] transition hover:border-[var(--primary)] cursor-pointer whitespace-nowrap"
              >
                Replace
              </button>
              <button
                type="button"
                aria-label="Remove uploaded .zip"
                onClick={() => onChange(null)}
                disabled={uploading}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 transition hover:bg-red-600 hover:text-white cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFile(f);
          }}
          className={`rounded-lg border border-dashed p-5 text-center transition ${
            dragging
              ? 'border-[var(--primary)] bg-red-950/25 shadow-[0_0_24px_rgba(220,38,38,0.18)]'
              : 'border-[var(--border-strong)] bg-[var(--bg-color)]'
          }`}
        >
          {uploading ? (
            <div className="mx-auto max-w-md space-y-3 text-left">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Gauge className="h-4 w-4 shrink-0 animate-pulse text-[var(--primary)]" />
                  <span className="truncate text-xs font-bold text-[var(--text-main)]">
                    {activeFileName || 'archive.zip'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  aria-label="Cancel .zip upload"
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-500/40 bg-red-950/40 px-2 py-1 text-[11px] font-semibold text-red-300 transition hover:bg-red-600 hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  Cancel
                </button>
              </div>

              <div className="flex items-center justify-between font-mono-tabular text-xs">
                <span className="text-[var(--text-muted)]">{stageLabel}</span>
                <span className="font-bold text-red-400">{progressInfo.percent}%</span>
              </div>

              <progress
                value={progressInfo.percent}
                max={100}
                className="block h-2.5 w-full overflow-hidden rounded-full border border-[var(--border)] bg-black/50 [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-gradient-to-r [&::-moz-progress-bar]:from-red-800 [&::-moz-progress-bar]:via-red-600 [&::-moz-progress-bar]:to-rose-400 [&::-webkit-progress-bar]:bg-black/50 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-gradient-to-r [&::-webkit-progress-value]:from-red-800 [&::-webkit-progress-value]:via-red-600 [&::-webkit-progress-value]:to-rose-400"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                <span>
                  {formatFileSize(progressInfo.loadedBytes)} /{' '}
                  {formatFileSize(progressInfo.totalBytes)}
                </span>
                <span>
                  {progressInfo.speedBps > 0
                    ? `${formatUploadSpeed(progressInfo.speedBps)}${
                        progressInfo.etaSec > 0
                          ? ` · ETA ${formatEta(progressInfo.etaSec)}`
                          : ''
                      }`
                    : 'Streaming...'}
                </span>
              </div>
            </div>
          ) : (
            <>
              <UploadCloud className="mx-auto mb-2 h-8 w-8 text-[var(--primary)]" />
              <p className="text-sm font-semibold">Drop a .zip file here</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                High-speed turbo stream · Verified .zip archives up to 1 GB
              </p>

              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-bold text-white transition hover:bg-[var(--primary-hover)] cursor-pointer whitespace-nowrap"
              >
                <FileArchive className="h-3.5 w-3.5" />
                Choose .zip File
              </button>
            </>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-400"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
