import { CheckCircle2, Search } from 'lucide-react';
import type { HardwareInfo } from '../types/mod';

interface DeviceScanModalProps {
  open: boolean;
  verified: boolean;
  hw: HardwareInfo;
}

export function DeviceScanModal({ open, verified, hw }: DeviceScanModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Device compatibility verification"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-xs rounded-xl border border-[var(--border-strong)] bg-[var(--card-bg)] p-6 text-center shadow-2xl">
        {!verified ? (
          <div className="relative mx-auto mb-4 flex h-16 w-16 items-center justify-center">
            <div className="h-16 w-16 animate-spin rounded-full border-4 border-[var(--primary)]/20 border-t-[var(--primary)]" />
            <Search className="absolute h-6 w-6 text-[var(--primary)]" />
          </div>
        ) : (
          <CheckCircle2 className="mx-auto mb-4 h-14 w-14 text-emerald-500" />
        )}

        <h3 className="font-display mb-1 text-lg font-bold">
          {verified ? 'Device Verified' : 'Verifying Device...'}
        </h3>
        <p className="mb-4 text-xs text-[var(--text-muted)]">
          {verified ? 'Preparing your download...' : 'Scanning system compatibility'}
        </p>

        {verified && (
          <div className="font-mono-tabular space-y-2 rounded-lg border border-[var(--border)] bg-[var(--bg-color)] p-3 text-xs">
            <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
              <span className="text-[var(--text-muted)]">Device</span>
              <strong>{hw.device}</strong>
            </div>
            <div className="flex justify-between border-b border-[var(--border)] pb-1.5">
              <span className="text-[var(--text-muted)]">Version</span>
              <strong>{hw.version}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Browser</span>
              <strong>{hw.browser}</strong>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
