import { Moon, Sun, Terminal } from 'lucide-react';

interface NavbarProps {
  logoText: string;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenCommunity: () => void;
}

export function Navbar({
  logoText,
  theme,
  onToggleTheme,
  onOpenCommunity,
}: NavbarProps) {
  return (
    <header className="fixed top-0 left-0 z-40 w-full border-b border-[var(--border-strong)] bg-[var(--nav-bg)]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:gap-6">
        {/* Brand Zone */}
        <a
          href="/"
          className="font-display flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight text-[var(--text-main)] whitespace-nowrap shrink-0"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/45 bg-red-950/40">
            <Terminal className="h-4 w-4 text-[var(--primary)]" />
          </span>
          <span>{logoText || 'LMOD-FREE'}</span>
        </a>

        {/* Navigation Links */}
        <nav
          aria-label="Primary Navigation"
          className="flex items-center gap-3 sm:gap-5 text-xs sm:text-sm font-medium text-[var(--text-muted)]"
        >
          <button
            type="button"
            onClick={onOpenCommunity}
            className="inline-flex items-center px-2.5 py-1.5 transition-colors hover:text-[var(--text-main)] hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
          >
            Channels
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--card-bg)] text-[var(--text-main)] transition hover:border-[var(--primary)] cursor-pointer shrink-0"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-red-700" />
            )}
          </button>
        </nav>
      </div>
    </header>
  );
}
