import type {
  ModItem,
  SiteSettings,
  StatsData,
  UserDevice,
  ZipPackageMeta,
} from '../types/mod';

export type AuthRole = 'admin' | 'owner';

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

export function uploadZipWithProgress(
  token: string,
  file: File,
  onProgress: (percent: number) => void
): Promise<{ ok: boolean; zipFile?: ZipPackageMeta; error?: string }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload-zip', true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300 && data.ok) {
          resolve({ ok: true, zipFile: data.zipFile });
        } else {
          resolve({ ok: false, error: data.error || 'Upload failed' });
        }
      } catch {
        resolve({ ok: false, error: 'Unexpected server response during .zip upload' });
      }
    };

    xhr.onerror = () => {
      resolve({ ok: false, error: 'Network error while uploading .zip file' });
    };

    const formData = new FormData();
    formData.append('zipFile', file);
    xhr.send(formData);
  });
}
