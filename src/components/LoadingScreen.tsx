import { useEffect, useState } from 'react';
import { Terminal, ArrowRight } from 'lucide-react';

interface LoadingScreenProps {
  visible: boolean;
  title: string;
  subtitle: string;
  image?: string;
  onSkip: () => void;
}

export function LoadingScreen({
  visible,
  title,
  subtitle,
  image,
  onSkip,
}: LoadingScreenProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [progress, setProgress] = useState(18);

  useEffect(() => {
    setImgFailed(false);
  }, [image]);

  useEffect(() => {
    if (!visible) return;
    setProgress(24);
    const t1 = window.setTimeout(() => setProgress(68), 160);
    const t2 = window.setTimeout(() => setProgress(100), 420);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading LMOD-FREE"
      className="terminal-grid-bg fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--bg-color)] px-5 text-center"
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--card-bg)] p-8 shadow-2xl">
        <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center overflow-hidden rounded-xl border border-red-500/40 bg-red-950/30">
          {image && !imgFailed ? (
            <img
              src={image}
              alt={title || 'LMOD-FREE'}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-14 w-14 object-contain"
            />
          ) : (
            <Terminal className="h-9 w-9 text-[var(--primary)]" />
          )}
        </div>

        <h1 className="font-display mb-2 text-2xl font-bold tracking-tight text-[var(--text-main)]">
          {title || 'Welcome to LMOD-FREE'}
        </h1>

        <p className="mb-6 text-sm leading-relaxed text-[var(--text-muted)]">
          {subtitle || 'Your DarkRed Terminal destination for verified .zip game mods'}
        </p>

        <div className="mb-2 flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>Initializing catalog</span>
          <span className="font-mono-tabular font-semibold text-red-400">{progress}%</span>
        </div>

        <progress
          value={progress}
          max={100}
          className="mb-6 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)] [&::-moz-progress-bar]:bg-[var(--primary)] [&::-webkit-progress-bar]:bg-[var(--border)] [&::-webkit-progress-value]:bg-[var(--primary)] [&::-webkit-progress-value]:transition-all [&::-webkit-progress-value]:duration-300"
        />

        <button
          type="button"
          onClick={onSkip}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-5 py-2 text-xs font-semibold text-[var(--text-main)] transition hover:border-[var(--primary)] hover:text-red-400 cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>Enter Store</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
