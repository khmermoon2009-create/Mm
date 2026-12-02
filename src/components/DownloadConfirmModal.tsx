import { useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  FileCode2,
  FolderOpen,
  HardDrive,
  Smartphone,
  X,
} from 'lucide-react';
import type { ModItem } from '../types/mod';
import { getPackageExtension } from '../utils/modUtils';

interface DownloadConfirmModalProps {
  mod: ModItem | null;
  onCancel: () => void;
  onConfirm: (mod: ModItem) => void;
}

const PRE_DOWNLOAD_TIPS = [
  {
    icon: AlertTriangle,
    title: '1. Uninstall the Original Game First',
    detail:
      'Remove the existing Manok Na Pula app or any older version from your device before installing the new .apk to avoid signature conflicts or "App Not Installed" errors.',
  },
  {
    icon: Smartphone,
    title: '2. Enable Install Unknown Apps',
    detail:
      'Open Settings > Security and turn on "Allow from this source" for Chrome or your File Manager so Android allows the .apk installation.',
  },
  {
    icon: HardDrive,
    title: '3. Check Storage Space & File Format (.apk / .zip / .lua)',
    detail:
      'Keep at least 2x the package size in free storage. If you download a .zip file, extract it with ZArchiver first before installing.',
  },
];

export function DownloadConfirmModal({
  mod,
  onCancel,
  onConfirm,
}: DownloadConfirmModalProps) {
  useEffect(() => {
    if (!mod) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mod, onCancel]);

  if (!mod) return null;

  const packageExt = mod.zipFile ? getPackageExtension(mod.zipFile.originalName) : null;
  const PackageIcon =
    packageExt === '.apk' ? Smartphone : packageExt === '.lua' ? FileCode2 : FileArchive;
  const targetName = mod.zipFile?.originalName || `${mod.title}.zip`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Confirm download for ${mod.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--card-bg)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--nav-bg)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-500/40 bg-red-500/10 text-[var(--primary)]">
              <PackageIcon className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold leading-tight text-[var(--text-main)]">
                Pre-Download Confirmation
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Please review this notice before downloading
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close download confirmation"
            onClick={onCancel}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-main)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Primary Required Alert */}
          <div className="rounded-lg border border-red-500/50 bg-red-500/10 p-3.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-bright)]" />
              <div>
                <p className="font-display text-sm font-bold text-[var(--text-main)]">
                  Please Delete Game Manok Na Pula before installing .apk
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                  Uninstall any older or original version of Manok Na Pula from your device first to prevent &quot;App Not Installed&quot; errors.
                </p>
              </div>
            </div>
          </div>

          {/* File Summary */}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)]/60 p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display truncate text-sm font-bold text-[var(--text-main)]">
                  {mod.title}
                </p>
                <p className="font-mono-tabular mt-0.5 flex items-center gap-1.5 truncate text-xs text-[var(--text-muted)]">
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                  <span className="truncate">{targetName}</span>
                </p>
              </div>
              <span className="font-mono-tabular shrink-0 text-xs font-semibold text-[var(--text-main)]">
                {mod.size || mod.zipFile?.sizeFormatted || 'Package'}
              </span>
            </div>
            {mod.zipFile?.sha256 && (
              <p className="font-mono-tabular mt-2 flex items-center gap-1.5 truncate border-t border-[var(--border)] pt-2 text-[11px] text-emerald-500">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">SHA-256: {mod.zipFile.sha256}</span>
              </p>
            )}
          </div>

          {/* Installation Checklist */}
          <div>
            <h3 className="font-display mb-2.5 text-xs font-bold tracking-wide text-[var(--text-muted)] uppercase">
              Installation Checklist
            </h3>
            <ul className="space-y-2.5">
              {PRE_DOWNLOAD_TIPS.map((tip, idx) => {
                const IconComp = tip.icon;
                return (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg-color)]/60 p-3"
                  >
                    <IconComp className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--text-main)]">{tip.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-muted)]">
                        {tip.detail}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border)] bg-[var(--nav-bg)] px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 rounded-lg border border-[var(--border)] bg-[var(--card-bg)] px-4 text-xs font-semibold text-[var(--text-main)] transition hover:border-[var(--primary)] cursor-pointer whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(mod)}
            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-5 text-xs font-bold text-white transition hover:bg-[var(--primary-hover)] cursor-pointer whitespace-nowrap sm:flex-initial"
          >
            <Download className="h-4 w-4" />
            <span>
              {packageExt ? `Confirm & Download ${packageExt}` : 'Confirm & Download'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
