import type {
  ModItem,
  SiteSettings,
  StatsData,
  TerminalStatusResponse,
  UserDevice,
  ZipPackageMeta,
} from '../types/mod';
import { computeFastFileSha256, planZipUploadChunks } from '../utils/modUtils';

export type AuthRole = 'admin' | 'owner';

export interface SavedAuthSession {
  token: string;
  role: AuthRole;
  email: string;
  savedAt: number;
}

const SESSION_KEY_PREFIX = 'lmod_saved_auth_';
const ACTIVE_SESSION_KEY = 'lmod_saved_auth_active';

export function saveRoleSession(session: SavedAuthSession): void {
  try {
    const raw = JSON.stringify(session);
    localStorage.setItem(`${SESSION_KEY_PREFIX}${session.role}`, raw);
    localStorage.setItem(ACTIVE_SESSION_KEY, raw);
  } catch {
    // ignore storage quota error
  }
}

export function getSavedSession(preferredRole?: AuthRole): SavedAuthSession | null {
  try {
    const keys = preferredRole
      ? [`${SESSION_KEY_PREFIX}${preferredRole}`, ACTIVE_SESSION_KEY]
      : [ACTIVE_SESSION_KEY, `${SESSION_KEY_PREFIX}owner`, `${SESSION_KEY_PREFIX}admin`];

    for (const key of keys) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<SavedAuthSession>;
      if (
        typeof parsed?.token === 'string' &&
        parsed.token.length > 10 &&
        (parsed.role === 'admin' || parsed.role === 'owner')
      ) {
        // An owner token is valid for both owner and admin panels
        if (preferredRole === 'owner' && parsed.role !== 'owner') continue;
        return {
          token: parsed.token,
          role: parsed.role,
          email: typeof parsed.email === 'string' ? parsed.email : '',
          savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function clearSavedSessions(role?: AuthRole): void {
  try {
    if (role) {
      localStorage.removeItem(`${SESSION_KEY_PREFIX}${role}`);
      const activeRaw = localStorage.getItem(ACTIVE_SESSION_KEY);
      if (activeRaw) {
        const parsed = JSON.parse(activeRaw) as Partial<SavedAuthSession>;
        if (parsed?.role === role) {
          localStorage.removeItem(ACTIVE_SESSION_KEY);
        }
      }
      return;
    }
    localStorage.removeItem(`${SESSION_KEY_PREFIX}admin`);
    localStorage.removeItem(`${SESSION_KEY_PREFIX}owner`);
    localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // ignore storage error
  }
}

export interface AuthStatusResponse {
  role: AuthRole;
  needsSetup: boolean;
  envConfigured: boolean;
  adminPanelEnabled: boolean;
}

export interface AuthActionResponse {
  ok: boolean;
  token?: string;
  role?: AuthRole;
  email?: string;
  error?: string;
}

export async function fetchSettings(): Promise<SiteSettings> {
  const res = await fetch('/api/settings', { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to load settings');
  return res.json();
}

export async function fetchMods(): Promise<ModItem[]> {
  const res = await fetch('/api/mods', { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to load mods');
  return res.json();
}

export async function fetchStats(): Promise<StatsData> {
  const res = await fetch('/api/stats', { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to load stats');
  return res.json();
}

export async function fetchTerminalStatus(): Promise<TerminalStatusResponse> {
  const res = await fetch('/api/terminal', { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to load terminal status');
  return res.json();
}

export async function heartbeatDevice(userRecordId: string): Promise<{ ok: boolean; blocked?: boolean }> {
  const res = await fetch('/api/user-verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: userRecordId }),
  });
  if (!res.ok) return { ok: false };
  return res.json();
}

export async function fetchAuthStatus(role: AuthRole): Promise<AuthStatusResponse> {
  const res = await fetch(`/api/auth/status?role=${role}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to check auth status');
  return res.json();
}

export async function bootstrapRole(
  role: AuthRole,
  email: string,
  password: string
): Promise<AuthActionResponse> {
  const res = await fetch('/api/auth/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, email, password }),
  });
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || 'Setup failed' };
  return data;
}

export async function loginRole(
  role: AuthRole,
  email: string,
  password: string
): Promise<AuthActionResponse> {
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, type: role }),
  });
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || 'Invalid credentials' };
  return data;
}

export async function verifyRoleToken(
  token: string,
  requiredRole: AuthRole = 'admin'
): Promise<{ ok: boolean; role?: AuthRole; email?: string }> {
  const res = await fetch(`/api/verify?role=${requiredRole}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) return { ok: false };
  return res.json();
}

export async function logoutApi(token: string): Promise<void> {
  await fetch('/api/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function fetchUsers(token: string): Promise<UserDevice[]> {
  const res = await fetch('/api/users', {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error('Failed to load users');
  return res.json();
}

export async function toggleBlockUserApi(
  token: string,
  id: string
): Promise<{ ok: boolean; isBlocked?: boolean; error?: string }> {
  const res = await fetch(`/api/users/${encodeURIComponent(id)}/block`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || 'Failed to toggle user block' };
  return data;
}

export async function deleteUserApi(
  token: string,
  id: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/users/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || 'Failed to delete device' };
  return data;
}

export async function saveSettingsApi(
  token: string,
  patch: Partial<SiteSettings>
): Promise<{ ok: boolean; settings?: SiteSettings; error?: string }> {
  const res = await fetch('/api/settings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(patch),
  });
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || 'Failed to save settings' };
  return data;
}

export async function saveModApi(
  token: string,
  payload: Partial<ModItem>
): Promise<{ ok: boolean; mod?: ModItem; error?: string }> {
  const res = await fetch('/api/mods', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || 'Failed to save mod' };
  return data;
}

export async function deleteModApi(
  token: string,
  id: number
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/mods/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || 'Failed to delete mod' };
  return data;
}

export async function clearLogsApi(token: string): Promise<boolean> {
  const res = await fetch('/api/stats/logs/clear', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.ok;
}

export async function resetStatApi(
  token: string,
  field: 'visits' | 'visits_minus_one' | 'global_downloads' | 'global_loves_ratings' | 'mods'
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/stats/reset/${field}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || 'Failed to reset stat' };
  return data;
}

export async function resetAllDataApi(token: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/stats/reset/all', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || 'Failed to reset all data' };
  return data;
}

export async function downloadRenderBundleZip(token: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/owner/export-render-zip', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return { ok: false, error: data.error || 'Failed to export Render bundle' };
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'lmod-free-render.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { ok: true };
}

export interface ZipUploadProgress {
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSec: number;
  stage: 'hashing' | 'uploading' | 'finalizing';
}

export interface ZipUploadResult {
  ok: boolean;
  zipFile?: ZipPackageMeta;
  error?: string;
  aborted?: boolean;
}

function sendRawChunkXhr(
  url: string,
  token: string,
  body: Blob,
  headers: Record<string, string>,
  onLoaded: (loaded: number) => void,
  registerXhr: (xhr: XMLHttpRequest) => () => void,
  signal?: AbortSignal
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('ABORTED'));
      return;
    }

    const xhr = new XMLHttpRequest();
    const unregister = registerXhr(xhr);
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    for (const [k, v] of Object.entries(headers)) {
      if (v) xhr.setRequestHeader(k, v);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onLoaded(Math.min(body.size, event.loaded));
      }
    };

    xhr.onload = () => {
      unregister();
      if (xhr.status >= 200 && xhr.status < 300) {
        onLoaded(body.size);
      }
      resolve({ status: xhr.status, text: xhr.responseText });
    };

    xhr.onerror = () => {
      unregister();
      reject(new Error('NETWORK_ERROR'));
    };

    xhr.onabort = () => {
      unregister();
      reject(new Error('ABORTED'));
    };

    xhr.send(body);
  });
}

export async function uploadZipWithProgress(
  token: string,
  file: File,
  onProgress: (progress: ZipUploadProgress) => void,
  options?: { signal?: AbortSignal }
): Promise<ZipUploadResult> {
  const signal = options?.signal;
  const totalBytes = file.size;

  const emitProgress = (
    loadedBytes: number,
    speedBps: number,
    stage: ZipUploadProgress['stage']
  ) => {
    const clamped = Math.min(totalBytes, Math.max(0, loadedBytes));
    const percent =
      stage === 'finalizing'
        ? 99
        : totalBytes > 0
        ? Math.min(99, Math.round((clamped / totalBytes) * 100))
        : 0;
    const remaining = Math.max(0, totalBytes - clamped);
    const etaSec = speedBps > 0 ? remaining / speedBps : 0;
    onProgress({
      percent,
      loadedBytes: clamped,
      totalBytes,
      speedBps,
      etaSec,
      stage,
    });
  };

  if (signal?.aborted) {
    return { ok: false, aborted: true, error: 'Upload cancelled.' };
  }

  emitProgress(0, 0, 'hashing');
  const sha256 = await computeFastFileSha256(file);
  if (signal?.aborted) {
    return { ok: false, aborted: true, error: 'Upload cancelled.' };
  }

  const plan = planZipUploadChunks(totalBytes);
  const activeXhrs = new Set<XMLHttpRequest>();
  const registerXhr = (xhr: XMLHttpRequest) => {
    activeXhrs.add(xhr);
    return () => activeXhrs.delete(xhr);
  };

  let uploadId = '';
  const abortAll = () => {
    for (const xhr of activeXhrs) {
      try {
        xhr.abort();
      } catch {
        // ignore abort errors
      }
    }
    activeXhrs.clear();
    if (uploadId) {
      void fetch(`/api/upload-zip/abort/${encodeURIComponent(uploadId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        keepalive: true,
      }).catch(() => {});
    }
  };

  const onAbortEvent = () => abortAll();
  signal?.addEventListener('abort', onAbortEvent, { once: true });

  const startTime = performance.now();
  let lastTickTime = startTime;
  let lastTickBytes = 0;
  let smoothedBps = 0;

  const updateThroughput = (loaded: number, stage: ZipUploadProgress['stage']) => {
    const now = performance.now();
    const dt = (now - lastTickTime) / 1000;
    if (dt >= 0.08) {
      const instBps = Math.max(0, (loaded - lastTickBytes) / dt);
      smoothedBps = smoothedBps > 0 ? smoothedBps * 0.65 + instBps * 0.35 : instBps;
      lastTickTime = now;
      lastTickBytes = loaded;
    } else if (smoothedBps === 0 && now - startTime > 30) {
      smoothedBps = (loaded / Math.max(0.03, (now - startTime) / 1000));
    }
    emitProgress(loaded, smoothedBps, stage);
  };

  try {
    // Fast path (<= 8 MB): single raw binary stream without FormData overhead
    if (plan.mode === 'raw') {
      emitProgress(0, 0, 'uploading');
      const res = await sendRawChunkXhr(
        '/api/upload-zip/raw',
        token,
        file,
        {
          'X-File-Name': encodeURIComponent(file.name),
          ...(sha256 ? { 'X-File-Sha256': sha256 } : {}),
        },
        (loaded) => updateThroughput(loaded, 'uploading'),
        registerXhr,
        signal
      );

      let parsed: { ok?: boolean; zipFile?: ZipPackageMeta; error?: string } = {};
      try {
        parsed = JSON.parse(res.text);
      } catch {
        return { ok: false, error: 'Unexpected server response during .zip upload' };
      }

      if (res.status >= 200 && res.status < 300 && parsed.ok && parsed.zipFile) {
        onProgress({
          percent: 100,
          loadedBytes: totalBytes,
          totalBytes,
          speedBps: smoothedBps,
          etaSec: 0,
          stage: 'finalizing',
        });
        return { ok: true, zipFile: parsed.zipFile };
      }
      return { ok: false, error: parsed.error || 'Upload failed' };
    }

    // Large file path (> 8 MB up to 1 GB): 4x parallel raw binary chunks
    const initRes = await fetch('/api/upload-zip/init', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        filename: file.name,
        sizeBytes: totalBytes,
        chunkSize: plan.chunkSize,
        sha256,
      }),
      signal,
    });
    const initData = (await initRes.json().catch(() => ({}))) as {
      ok?: boolean;
      uploadId?: string;
      error?: string;
    };
    if (!initRes.ok || !initData.ok || !initData.uploadId) {
      return { ok: false, error: initData.error || 'Failed to initialize .zip upload' };
    }

    uploadId = initData.uploadId;
    const chunkLoaded = new Float64Array(plan.totalChunks);
    const reportAllChunks = () => {
      let sum = 0;
      for (let i = 0; i < chunkLoaded.length; i++) sum += chunkLoaded[i];
      updateThroughput(sum, 'uploading');
    };

    let nextJobIdx = 0;
    const CONCURRENCY = Math.min(4, plan.totalChunks);

    const runWorker = async () => {
      while (true) {
        if (signal?.aborted) throw new Error('ABORTED');
        const idx = nextJobIdx++;
        if (idx >= plan.chunks.length) break;

        const chunk = plan.chunks[idx];
        const blob = file.slice(chunk.start, chunk.end);
        let uploaded = false;
        let lastError = 'Chunk upload failed';

        for (let attempt = 0; attempt < 3 && !uploaded; attempt++) {
          if (signal?.aborted) throw new Error('ABORTED');
          try {
            const res = await sendRawChunkXhr(
              `/api/upload-zip/chunk/${encodeURIComponent(uploadId)}/${chunk.index}`,
              token,
              blob,
              {},
              (loaded) => {
                chunkLoaded[chunk.index] = loaded;
                reportAllChunks();
              },
              registerXhr,
              signal
            );

            if (res.status >= 200 && res.status < 300) {
              chunkLoaded[chunk.index] = chunk.end - chunk.start;
              reportAllChunks();
              uploaded = true;
            } else {
              const errJson = JSON.parse(res.text || '{}') as { error?: string };
              lastError = errJson.error || `Server rejected chunk ${chunk.index}`;
              if (res.status >= 400 && res.status < 500 && res.status !== 429) {
                throw new Error(lastError);
              }
            }
          } catch (err) {
            if (err instanceof Error && err.message === 'ABORTED') throw err;
            if (err instanceof Error && err.message !== 'NETWORK_ERROR') {
              lastError = err.message;
              if (attempt === 2) throw err;
            }
            await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
          }
        }

        if (!uploaded) {
          throw new Error(lastError);
        }
      }
    };

    await Promise.all(Array.from({ length: CONCURRENCY }, () => runWorker()));

    if (signal?.aborted) {
      return { ok: false, aborted: true, error: 'Upload cancelled.' };
    }

    emitProgress(totalBytes, smoothedBps, 'finalizing');

    const completeRes = await fetch(`/api/upload-zip/complete/${encodeURIComponent(uploadId)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sha256 }),
      signal,
    });
    const completeData = (await completeRes.json().catch(() => ({}))) as {
      ok?: boolean;
      zipFile?: ZipPackageMeta;
      error?: string;
    };

    if (!completeRes.ok || !completeData.ok || !completeData.zipFile) {
      return { ok: false, error: completeData.error || 'Failed to finalize .zip upload' };
    }

    onProgress({
      percent: 100,
      loadedBytes: totalBytes,
      totalBytes,
      speedBps: smoothedBps,
      etaSec: 0,
      stage: 'finalizing',
    });

    return { ok: true, zipFile: completeData.zipFile };
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.message === 'ABORTED')) {
      return { ok: false, aborted: true, error: 'Upload cancelled.' };
    }
    if (uploadId) abortAll();
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error while uploading .zip file',
    };
  } finally {
    signal?.removeEventListener('abort', onAbortEvent);
  }
}
