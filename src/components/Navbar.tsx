import { Moon, Sun, Terminal } from 'lucide-react';

interface NavbarProps {
  logoText: string;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenCommunity: () => void;
  onOpenAdmin: () => void;
  onOpenOwner: () => void;
}

export function Navbar({
  logoText,
  theme,
  onToggleTheme,
  onOpenCommunity,
  onOpenAdmin,
  onOpenOwner,
}: NavbarProps) {
  return (
    <header className="fixed top-0 left-0 z-40 w-full border-b border-[var(--border)] bg-[var(--nav-bg)]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:gap-8">
        {/* Brand Zone */}
        <a
          href="/"
          className="font-display flex items-center gap-2 text-lg font-bold tracking-tight text-[var(--text-main)] whitespace-nowrap shrink-0"
        >
          <Terminal className="h-5 w-5 text-[var(--primary)]" />
          <span>{logoText || 'LMOD-FREE'}</span>
        </a>

        {/* Navigation Links */}
        <nav
          aria-label="Primary Navigation"
          className="flex items-center gap-4 sm:gap-6 text-sm font-medium text-[var(--text-muted)]"
        >
          <button
            type="button"
            onClick={onOpenCommunity}
            className="transition-colors hover:text-[var(--text-main)] hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
          >
            Channels
          </button>

          <button
            type="button"
            onClick={onOpenAdmin}
            aria-label="Admin Control"
            className="transition-colors hover:text-[var(--text-main)] hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
          >
            Admin
          </button>

          <button
            type="button"
            onClick={onOpenOwner}
            aria-label="Owner Control"
            className="text-red-400 transition-colors hover:text-red-300 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
          >
            Owner
          </button>
        </nav>

        {/* Primary Action / Theme Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--card-bg)] text-[var(--text-main)] transition hover:border-[var(--primary)] cursor-pointer shrink-0"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-red-700" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
