import { Play, ShieldCheck } from 'lucide-react';
import { AnimatedNumber } from './AnimatedNumber';

interface HeroSectionProps {
  heroTitle: string;
  heroSubtitle: string;
  modsCount: number;
  downloadsCount: number;
  visitsCount: number;
  onBrowseMods: () => void;
  onOpenSafety: () => void;
}

export function HeroSection({
  heroTitle,
  heroSubtitle,
  modsCount,
  downloadsCount,
  visitsCount,
  onBrowseMods,
  onOpenSafety,
}: HeroSectionProps) {
  const parts = heroTitle.split('Game Mods');

  return (
    <section className="mx-auto w-full max-w-5xl px-4 pt-10 pb-8 text-center md:pt-14 md:pb-12">
      <p className="mb-4 text-xs font-medium text-[var(--text-muted)]">
        <span className="font-mono-tabular font-semibold text-[var(--text-main)]">{modsCount}</span>{' '}
        mods
        <span aria-hidden="true" className="mx-2 text-red-500">
          ·
        </span>
        <span className="font-mono-tabular font-semibold text-[var(--text-main)]">
          {downloadsCount.toLocaleString()}
        </span>{' '}
        verified downloads tracked
      </p>

      <h1 className="font-display mx-auto mb-3 max-w-3xl text-3xl font-bold leading-tight text-balance md:text-5xl">
        {parts.length > 1 ? (
          <>
            {parts[0]}
            <span className="text-[var(--primary)]">Game Mods</span>
            {parts[1]}
          </>
        ) : (
          heroTitle
        )}
      </h1>

      <p className="mx-auto mb-7 max-w-2xl text-sm leading-relaxed text-[var(--text-muted)] md:text-base">
        {heroSubtitle}
      </p>

      <div className="mb-9 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={onBrowseMods}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--primary)] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[var(--primary-hover)] cursor-pointer whitespace-nowrap shrink-0"
        >
          <Play className="h-4 w-4 fill-current" />
          Browse Mods
        </button>

        <button
          type="button"
          onClick={onOpenSafety}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--card-bg)] px-6 py-2.5 text-sm font-semibold text-[var(--text-main)] transition hover:border-[var(--primary)] cursor-pointer whitespace-nowrap shrink-0"
        >
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          Is it safe?
        </button>
      </div>

      <div className="mx-auto grid max-w-xl grid-cols-3 divide-x divide-[var(--border)] border-y border-[var(--border)] py-4">
        <div className="flex flex-col items-center px-2">
          <AnimatedNumber
            value={downloadsCount}
            className="font-mono-tabular text-2xl font-bold md:text-3xl"
          />
          <span className="mt-1 text-xs font-medium text-[var(--text-muted)]">Downloads</span>
        </div>
        <div className="flex flex-col items-center px-2">
          <AnimatedNumber
            value={visitsCount}
            className="font-mono-tabular text-2xl font-bold md:text-3xl"
          />
          <span className="mt-1 text-xs font-medium text-[var(--text-muted)]">Total Visits</span>
        </div>
        <div className="flex flex-col items-center px-2">
          <AnimatedNumber
            value={modsCount}
            className="font-mono-tabular text-2xl font-bold md:text-3xl"
          />
          <span className="mt-1 text-xs font-medium text-[var(--text-muted)]">Total Mods</span>
        </div>
      </div>
    </section>
  );
}
