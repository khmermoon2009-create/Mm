import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bolt,
  Car,
  CheckCircle2,
  Compass,
  Download,
  Gamepad2,
  Heart,
  Share2,
  Skull,
  Star,
  Tag,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  HardwareInfo,
  ModItem,
  SiteSettings,
  StatsData,
  ToastMessage,
  ToastType,
} from './types/mod';
import {
  clearSavedSessions,
  fetchMods,
  fetchSettings,
  fetchStats,
  getSavedSession,
  heartbeatDevice,
  logoutApi,
  saveRoleSession,
  verifyRoleToken,
} from './services/api';
import type { AuthRole } from './services/api';
import { filterModsByCategory, isSafeHttpUrl } from './utils/modUtils';
import { LoadingScreen } from './components/LoadingScreen';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { ModCard } from './components/ModCard';
import { ModDetailModal } from './components/ModDetailModal';
import { CommunityModal } from './components/CommunityModal';
import { SafeModsModal } from './components/SafeModsModal';
import { RealOnlineTerminal } from './components/RealOnlineTerminal';
import { AdminAuthView } from './components/AdminAuthView';
import { AdminDashboard } from './components/AdminDashboard';
import { OwnerDashboard } from './components/OwnerDashboard';

type AppView = 'store' | 'admin' | 'owner' | 'terminal';

function resolveViewFromLocation(): AppView {
  if (typeof window === 'undefined') return 'store';
  const pathname = window.location.pathname.toLowerCase();
  const queryView = new URLSearchParams(window.location.search).get('view');
  if (pathname === '/terminal' || queryView === 'terminal') {
    return 'terminal';
  }
  if (pathname === '/owner' || pathname === '/ownerlayloch.html' || queryView === 'owner') {
    return 'owner';
  }
  if (
    pathname === '/admin' ||
    pathname === '/adminlayloch.html' ||
    pathname === '/layadmin.html' ||
    queryView === 'admin'
  ) {
    return 'admin';
  }
  return 'store';
}

function detectHardware(): HardwareInfo {
  const ua = navigator.userAgent;
  let os = 'Desktop';
  let version = 'Unknown OS';
  let device = 'Desktop PC';
  let browser = 'Browser';

  if (/android/i.test(ua)) {
    os = 'Android';
    const match = ua.match(/Android\s([0-9.]+)/);
    version = match ? `Android ${match[1]}` : 'Android';
    device = window.innerWidth > 600 ? 'Android Tablet' : 'Android Phone';
  } else if (/iPad|iPhone|iPod/.test(ua)) {
    os = 'iOS';
    const match = ua.match(/OS\s([0-9_]+)/);
    version = match ? `iOS ${match[1].replace(/_/g, '.')}` : 'iOS';
    device = 'Apple iPhone';
  } else if (/windows/i.test(ua)) {
    os = 'Windows';
    version = 'Windows 10/11';
  } else if (/mac/i.test(ua)) {
    os = 'MacOS';
    version = 'MacOS';
  } else if (/linux/i.test(ua)) {
    os = 'Linux';
    version = 'Linux';
  }

  if (ua.includes('Edg')) browser = 'Edge';
  else if (ua.includes('Chrome')) browser = 'Chrome';
  else if (ua.includes('Firefox')) browser = 'Firefox';
  else if (ua.includes('Safari')) browser = 'Safari';

  return { os, version, device, browser };
}

function getOrCreateDeviceId(deviceLabel: string): string {
  try {
    let deviceId = localStorage.getItem('gm_device_id');
    if (!deviceId) {
      deviceId = `${deviceLabel}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`.replace(
        /\s+/g,
        ''
      );
      localStorage.setItem('gm_device_id', deviceId);
    }
    return deviceId;
  } catch {
    return `${deviceLabel}-${Date.now()}`.replace(/\s+/g, '');
  }
}

function clearDeviceActionMarkers() {
  try {
    localStorage.removeItem('gm_visited');
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (
        k &&
        (k.startsWith('gm_loved_') ||
          k.startsWith('gm_rated_') ||
          k.startsWith('gm_downloaded_'))
      ) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

function getCategoryIcon(iconName: string) {
  switch (iconName) {
    case 'fa-bolt':
      return Bolt;
    case 'fa-car':
      return Car;
    case 'fa-skull':
    case 'fa-ghost':
      return Skull;
    case 'fa-compass':
      return Compass;
    case 'fa-gamepad':
      return Gamepad2;
    default:
      return Tag;
  }
}

export default function App() {
  const [view, setView] = useState<AppView>(() => resolveViewFromLocation());
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionRole, setSessionRole] = useState<AuthRole | null>(null);
  const [restoringAuth, setRestoringAuth] = useState<boolean>(() => Boolean(getSavedSession()));

  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('gm_theme') === 'light' ? 'light' : 'dark'
  );

  const [showLoader, setShowLoader] = useState<boolean>(() => resolveViewFromLocation() === 'store');

  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [mods, setMods] = useState<ModItem[]>([]);
  const [stats, setStats] = useState<StatsData>({
    visits: 0,
    global_downloads: 0,
    global_loves: 0,
    global_ratings: 0,
    total_users: 0,
    resetEpoch: 1,
    mods: {},
    logs: [],
  });

  const [activeCategory, setActiveCategory] = useState('all');
  const [selectedMod, setSelectedMod] = useState<ModItem | null>(null);
  const [communityOpen, setCommunityOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);

  const [hwInfo] = useState<HardwareInfo>(() => detectHardware());
  const [deviceId] = useState<string>(() => getOrCreateDeviceId(hwInfo.device));
  const userRecordIdRef = useRef<string>('');

  const [lovedIds, setLovedIds] = useState<Record<number, boolean>>({});
  const [ratedIds, setRatedIds] = useState<Record<number, boolean>>({});
  const [autoSlideEnabled, setAutoSlideEnabled] = useState(true);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [userName, setUserName] = useState('Guest');

  useEffect(() => {
    if (theme === 'light') {
      document.body.setAttribute('data-theme', 'light');
    } else {
      document.body.removeAttribute('data-theme');
    }
    localStorage.setItem('gm_theme', theme);
  }, [theme]);

  useEffect(() => {
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setView(resolveViewFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!showLoader || view !== 'store') return;
    const hideTimer = window.setTimeout(() => {
      setShowLoader(false);
    }, 850);
    return () => window.clearTimeout(hideTimer);
  }, [showLoader, view]);

  // Restore saved Admin / Owner login across page reloads & navigation
  useEffect(() => {
    let active = true;
    const preferredRole: AuthRole | undefined =
      view === 'owner' ? 'owner' : view === 'admin' ? 'admin' : undefined;

    // Already authenticated with sufficient role
    if (sessionToken && sessionRole) {
      if (preferredRole !== 'owner' || sessionRole === 'owner') {
        setRestoringAuth(false);
        return;
      }
    }

    const saved = getSavedSession(preferredRole);
    if (!saved) {
      setRestoringAuth(false);
      return;
    }

    setRestoringAuth(true);
    const verifyTarget: AuthRole = preferredRole || saved.role;
    verifyRoleToken(saved.token, verifyTarget)
      .then((res) => {
        if (!active) return;
        if (res.ok && res.role) {
          setSessionToken(saved.token);
          setSessionRole(res.role);
        } else if (!preferredRole || saved.role === preferredRole) {
          clearSavedSessions(saved.role);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setRestoringAuth(false);
      });

    return () => {
      active = false;
    };
  }, [view, sessionToken, sessionRole]);

  function syncResetEpoch(nextEpoch?: number) {
    if (typeof nextEpoch !== 'number' || nextEpoch <= 0) return;
    try {
      const prevEpoch = Number(localStorage.getItem('gm_reset_epoch') || '0');
      if (prevEpoch !== 0 && prevEpoch !== nextEpoch) {
        clearDeviceActionMarkers();
        setLovedIds({});
        setRatedIds({});
      }
      localStorage.setItem('gm_reset_epoch', String(nextEpoch));
    } catch {
      // ignore storage errors
    }
  }

  function addToast(type: ToastType, message: string) {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  }

  async function loadStoreData() {
    try {
      const [cfg, modList, st] = await Promise.all([
        fetchSettings(),
        fetchMods(),
        fetchStats(),
      ]);
      syncResetEpoch(st.resetEpoch);
      setSettings(cfg);
      setMods(modList);
      setStats(st);

      const lovedMap: Record<number, boolean> = {};
      const ratedMap: Record<number, boolean> = {};
      modList.forEach((m) => {
        if (localStorage.getItem(`gm_loved_${m.id}`)) lovedMap[m.id] = true;
        if (localStorage.getItem(`gm_rated_${m.id}`)) ratedMap[m.id] = true;
      });
      setLovedIds(lovedMap);
      setRatedIds(ratedMap);

      const hash = window.location.hash;
      if (hash.startsWith('#mod-')) {
        const id = Number(hash.replace('#mod-', ''));
        const matched = modList.find((m) => m.id === id);
        if (matched) setSelectedMod(matched);
      }
    } catch {
      // ignore initial fetch error
    }
  }

  useEffect(() => {
    void loadStoreData();

    fetch('/api/auth-device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId,
        country: 'US',
        device: hwInfo.device,
        version: hwInfo.version,
      }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.user?.id) {
          userRecordIdRef.current = data.user.id;
        }
        const resolvedName = data?.user?.name || 'Guest';
        if (data?.user?.name) setUserName(resolvedName);

        // 1 device = 1 visit increment (enforced both client-side and server-side by deviceId)
        fetch('/api/stats/visit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userName: resolvedName, deviceId }),
        })
          .then((r) => r.json())
          .then((visitRes) => {
            if (visitRes?.counted) {
              void fetchStats().then((fresh) => {
                syncResetEpoch(fresh.resetEpoch);
                setStats(fresh);
              });
            }
          })
          .catch(() => {});
      })
      .catch(() => {});

    const syncTimer = window.setInterval(() => {
      fetchStats()
        .then((fresh) => {
          syncResetEpoch(fresh.resetEpoch);
          setStats(fresh);
        })
        .catch(() => {});
    }, 5000);

    const heartbeatTimer = window.setInterval(() => {
      if (userRecordIdRef.current) {
        void heartbeatDevice(userRecordIdRef.current).catch(() => {});
      }
    }, 20000);

    const handlePageHide = () => {
      if (!userRecordIdRef.current || !navigator.sendBeacon) return;
      const payload = new Blob([JSON.stringify({ id: userRecordIdRef.current })], {
        type: 'application/json',
      });
      navigator.sendBeacon('/api/user-offline', payload);
    };
    window.addEventListener('pagehide', handlePageHide);

    const slideCutoff = window.setTimeout(() => {
      setAutoSlideEnabled(false);
    }, 20000);

    return () => {
      window.clearInterval(syncTimer);
      window.clearInterval(heartbeatTimer);
      window.removeEventListener('pagehide', handlePageHide);
      window.clearTimeout(slideCutoff);
    };
  }, [deviceId, hwInfo.device, hwInfo.version]);

  function navigateTo(target: AppView) {
    setView(target);
    const nextPath =
      target === 'owner'
        ? '/owner'
        : target === 'admin'
        ? '/admin'
        : target === 'terminal'
        ? '/terminal'
        : '/';
    window.history.pushState(null, '', nextPath);
  }

  async function handleDownload(mod: ModItem) {
    if (settings && !settings.downloadsEnabled) {
      addToast('error', 'Downloads are temporarily disabled by Owner.');
      return;
    }

    try {
      const res = await fetch(`/api/stats/action/download/${mod.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userName, deviceId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        addToast('error', err.error || 'Download failed.');
        return;
      }

      const freshStats = await fetchStats();
      syncResetEpoch(freshStats.resetEpoch);
      setStats(freshStats);

      if (mod.zipFile) {
        const a = document.createElement('a');
        a.href = `/api/mods/${mod.id}/download`;
        a.download = mod.zipFile.originalName || `${mod.title}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        addToast('download', `Downloading ${mod.zipFile.originalName}`);
      } else if (isSafeHttpUrl(mod.downloadUrl)) {
        const a = document.createElement('a');
        a.href = mod.downloadUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        addToast('download', 'Download started!');
      }
    } catch {
      addToast('error', 'Network error starting download.');
    }
  }

  async function handleLove(id: number) {
    if (lovedIds[id]) {
      addToast('love', 'You already loved this mod!');
      return;
    }
    localStorage.setItem(`gm_loved_${id}`, 'true');
    setLovedIds((prev) => ({ ...prev, [id]: true }));
    addToast('love', 'Thanks for loves!');
    await fetch(`/api/stats/action/love/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userName, deviceId }),
    }).catch(() => {});
    fetchStats()
      .then((fresh) => {
        syncResetEpoch(fresh.resetEpoch);
        setStats(fresh);
      })
      .catch(() => {});
  }

  async function handleRate(id: number) {
    if (ratedIds[id]) {
      addToast('rating', 'You already rated this mod!');
      return;
    }
    localStorage.setItem(`gm_rated_${id}`, 'true');
    setRatedIds((prev) => ({ ...prev, [id]: true }));
    addToast('rating', 'Thanks for rating!');
    await fetch(`/api/stats/action/rating/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userName, deviceId }),
    }).catch(() => {});
    fetchStats()
      .then((fresh) => {
        syncResetEpoch(fresh.resetEpoch);
        setStats(fresh);
      })
      .catch(() => {});
  }

  async function handleShare(mod: ModItem) {
    const shareUrl = `${window.location.origin}/#mod-${mod.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: mod.title, url: shareUrl });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        addToast('share', 'Link copied to clipboard!');
      }
    } catch {
      // user cancelled share
    }
  }

  const filteredMods = useMemo(
    () => filterModsByCategory(mods, activeCategory),
    [mods, activeCategory]
  );

  const activeCategoryName = useMemo(() => {
    if (activeCategory === 'all') return 'All Mods';
    return settings?.categories.find((c) => c.id === activeCategory)?.name || 'Mods';
  }, [activeCategory, settings]);

  const canAccessOwner = Boolean(sessionToken && sessionRole === 'owner');
  const canAccessAdmin = Boolean(
    sessionToken &&
      (sessionRole === 'owner' ||
        (sessionRole === 'admin' && settings?.adminPanelEnabled !== false))
  );

  async function handleAuthenticated(tok: string, email: string, role: AuthRole) {
    const verified = await verifyRoleToken(tok, role);
    if (verified.ok) {
      const resolvedRole = verified.role || role;
      setSessionToken(tok);
      setSessionRole(resolvedRole);
      saveRoleSession({
        token: tok,
        role: resolvedRole,
        email: verified.email || email,
        savedAt: Date.now(),
      });
    }
  }

  async function handleLogout() {
    if (sessionToken) {
      await logoutApi(sessionToken).catch(() => {});
    }
    clearSavedSessions();
    setSessionToken(null);
    setSessionRole(null);
  }

  if (settings?.maintenance && view === 'store') {
    return (
      <div className="terminal-grid-bg flex min-h-screen flex-col items-center justify-center bg-[var(--bg-color)] p-6 text-center text-[var(--text-main)]">
        <div className="w-full max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--card-bg)] p-8 shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl border border-red-500/40 bg-red-950/30">
            <Wrench className="h-7 w-7 text-[var(--primary)]" />
          </div>
          <p className="font-mono-tabular mb-1 text-[11px] font-semibold tracking-widest text-red-400 uppercase">
            System Maintenance
          </p>
          <h1 className="font-display mb-2 text-2xl font-bold">Under Maintenance</h1>
          <p className="text-sm text-[var(--text-muted)]">
            We are currently updating the LMOD-FREE platform. Please check back shortly.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Toast Notifications */}
      <div className="pointer-events-none fixed top-20 right-4 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--card-bg)] px-4 py-2.5 text-xs font-bold shadow-xl"
          >
            {t.type === 'rating' && <Star className="h-4 w-4 text-red-400" />}
            {t.type === 'love' && <Heart className="h-4 w-4 text-red-500" />}
            {t.type === 'download' && <Download className="h-4 w-4 text-[var(--primary)]" />}
            {t.type === 'share' && <Share2 className="h-4 w-4 text-red-400" />}
            {t.type === 'success' && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
            {t.type === 'error' && <XCircle className="h-4 w-4 text-red-500" />}
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {view === 'owner' ? (
        restoringAuth ? (
          <div className="terminal-grid-bg flex min-h-screen items-center justify-center bg-[var(--bg-color)] p-6 text-center text-[var(--text-main)]">
            <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--card-bg)] px-6 py-5">
              <Terminal className="mx-auto mb-2 h-6 w-6 animate-pulse text-[var(--primary)]" />
              <p className="font-mono-tabular text-xs font-bold text-red-400">
                RESTORING OWNER SESSION...
              </p>
            </div>
          </div>
        ) : canAccessOwner && sessionToken ? (
          <OwnerDashboard
            token={sessionToken}
            onLogout={handleLogout}
            onBackToStore={() => navigateTo('store')}
            onOpenAdmin={() => navigateTo('admin')}
            onPreviewLoader={() => {
              navigateTo('store');
              setShowLoader(true);
            }}
            onModsChanged={() => {
              void loadStoreData();
            }}
            onNotify={(type, msg) => addToast(type, msg)}
          />
        ) : (
          <AdminAuthView
            role="owner"
            onAuthenticated={handleAuthenticated}
            onBackToStore={() => navigateTo('store')}
            onSwitchRole={(r) => navigateTo(r)}
          />
        )
      ) : view === 'admin' ? (
        restoringAuth ? (
          <div className="terminal-grid-bg flex min-h-screen items-center justify-center bg-[var(--bg-color)] p-6 text-center text-[var(--text-main)]">
            <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--card-bg)] px-6 py-5">
              <Terminal className="mx-auto mb-2 h-6 w-6 animate-pulse text-[var(--primary)]" />
              <p className="font-mono-tabular text-xs font-bold text-red-400">
                RESTORING ADMIN SESSION...
              </p>
            </div>
          </div>
        ) : canAccessAdmin && sessionToken ? (
          <AdminDashboard
            token={sessionToken}
            onLogout={handleLogout}
            onBackToStore={() => navigateTo('store')}
            onOpenOwner={() => navigateTo('owner')}
            onModsChanged={() => {
              void loadStoreData();
            }}
            onNotify={(type, msg) => addToast(type, msg)}
          />
        ) : (
          <AdminAuthView
            role="admin"
            onAuthenticated={handleAuthenticated}
            onBackToStore={() => navigateTo('store')}
            onSwitchRole={(r) => navigateTo(r)}
          />
        )
      ) : view === 'terminal' ? (
        <div className="terminal-grid-bg min-h-screen bg-[var(--bg-color)] px-4 py-6 text-[var(--text-main)]">
          <div className="mx-auto max-w-4xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--nav-bg)] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-500/45 bg-red-950/40">
                  <Terminal className="h-4.5 w-4.5 text-[var(--primary)]" />
                </div>
                <div>
                  <p className="font-mono-tabular text-[10px] font-semibold tracking-widest text-red-400 uppercase">
                    DARKRED // STANDALONE TERMINAL
                  </p>
                  <h1 className="font-display text-lg font-bold leading-tight">
                    Real Online Terminal
                  </h1>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigateTo('store')}
                className="rounded-lg border border-[var(--border)] bg-[var(--card-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--text-main)] transition hover:border-[var(--primary)] cursor-pointer"
              >
                Back to Storefront
              </button>
            </div>

            <RealOnlineTerminal
              mode="embedded"
              onOpenAdmin={() => navigateTo('admin')}
              onOpenOwner={() => navigateTo('owner')}
              titleLabel="DARKRED // REAL ONLINE TERMINAL"
            />
          </div>
        </div>
      ) : (
        <div className="terminal-grid-bg min-h-screen pt-14">
          <LoadingScreen
            visible={showLoader}
            title={settings?.loaderTitle || 'Welcome to LMOD-FREE'}
            subtitle={
              settings?.loaderSubtitle ||
              'Your DarkRed Terminal destination for verified .zip game mods'
            }
            image={settings?.loaderImage}
            onSkip={() => setShowLoader(false)}
          />

          <Navbar
            logoText={settings?.logoText || 'LMOD-FREE'}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            onOpenCommunity={() => setCommunityOpen(true)}
          />

          {settings?.announcement && (
            <div className="border-b border-red-500/40 bg-red-950/40 px-4 py-2 text-center text-xs font-semibold text-red-200">
              {settings.announcement}
            </div>
          )}

          <main>
            <HeroSection
              heroTitle={settings?.heroTitle || 'Download The Best Game Mods Instantly'}
              heroSubtitle={
                settings?.heroSubtitle ||
                'Discover, download, and manage verified .zip game mod packages.'
              }
              modsCount={mods.length}
              downloadsCount={stats.global_downloads}
              visitsCount={stats.visits}
              onBrowseMods={() =>
                document.getElementById('mods-section')?.scrollIntoView({ behavior: 'smooth' })
              }
              onOpenSafety={() => setSafetyOpen(true)}
            />

            {/* Browse by Category */}
            <section className="mx-auto max-w-6xl px-4 pb-8">
              <h2 className="font-display mb-3.5 text-lg font-bold">Browse by Category</h2>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setActiveCategory('all')}
                  className={`flex flex-col items-center rounded-xl border p-4 text-center transition cursor-pointer ${
                    activeCategory === 'all'
                      ? 'border-[var(--primary)] bg-red-950/25'
                      : 'border-[var(--border)] bg-[var(--card-bg)] hover:border-[var(--primary)]/50'
                  }`}
                >
                  <Gamepad2
                    className={`mb-2 h-5 w-5 ${
                      activeCategory === 'all' ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'
                    }`}
                  />
                  <span className="text-xs font-bold">All Mods</span>
                </button>

                {(settings?.categories || []).map((cat) => {
                  const IconComp = getCategoryIcon(cat.icon);
                  const active = activeCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveCategory(cat.id)}
                      className={`flex flex-col items-center rounded-xl border p-4 text-center transition cursor-pointer ${
                        active
                          ? 'border-[var(--primary)] bg-red-950/25'
                          : 'border-[var(--border)] bg-[var(--card-bg)] hover:border-[var(--primary)]/50'
                      }`}
                    >
                      <IconComp
                        className={`mb-2 h-5 w-5 ${
                          active ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'
                        }`}
                      />
                      <span className="text-xs font-bold">{cat.name}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Mods Grid */}
            <section id="mods-section" className="mx-auto max-w-6xl px-4 pb-12">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-lg font-bold">{activeCategoryName}</h2>
                <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                  {filteredMods.length} {filteredMods.length === 1 ? 'mod' : 'mods'}
                </span>
              </div>

              {filteredMods.length === 0 ? (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--card-bg)] p-10 text-center text-sm text-[var(--text-muted)]">
                  No mods available in this category yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {filteredMods.map((mod) => {
                    const modStats = stats.mods[String(mod.id)] || {
                      downloads: 0,
                      loves: 0,
                      ratings: 0,
                    };
                    return (
                      <ModCard
                        key={mod.id}
                        mod={mod}
                        stats={modStats}
                        hasLoved={Boolean(lovedIds[mod.id])}
                        hasRated={Boolean(ratedIds[mod.id])}
                        autoSlideEnabled={autoSlideEnabled}
                        onDownload={handleDownload}
                        onOpenDetails={(m) => {
                          setSelectedMod(m);
                          window.location.hash = `mod-${m.id}`;
                        }}
                        onRate={handleRate}
                        onLove={handleLove}
                        onShare={handleShare}
                      />
                    );
                  })}
                </div>
              )}
            </section>
          </main>

          <footer className="border-t border-[var(--border)] bg-[var(--nav-bg)] px-4 py-6 text-center text-xs text-[var(--text-muted)]">
            <p className="font-mono-tabular">
              &copy; 2026 {settings?.logoText || 'LMOD-FREE'}. All rights reserved.
            </p>
          </footer>

          <ModDetailModal
            mod={selectedMod}
            stats={
              selectedMod
                ? stats.mods[String(selectedMod.id)] || { downloads: 0, loves: 0, ratings: 0 }
                : { downloads: 0, loves: 0, ratings: 0 }
            }
            hasLoved={selectedMod ? Boolean(lovedIds[selectedMod.id]) : false}
            hasRated={selectedMod ? Boolean(ratedIds[selectedMod.id]) : false}
            onClose={() => {
              setSelectedMod(null);
              window.history.replaceState(null, '', window.location.pathname);
            }}
            onDownload={handleDownload}
            onRate={handleRate}
            onLove={handleLove}
            onShare={handleShare}
          />

          <CommunityModal
            open={communityOpen}
            links={settings?.communityLinks || []}
            onClose={() => setCommunityOpen(false)}
          />

          <SafeModsModal
            open={safetyOpen}
            safePromise={
              settings?.safePromise ||
              'Every mod and .zip package on LMOD-FREE is checked before going online.'
            }
            safeRules={
              settings?.safeRules ||
              'Download only from the official LMOD-FREE website.\nKeep your game client updated.'
            }
            onClose={() => setSafetyOpen(false)}
          />
        </div>
      )}
    </>
  );
}
