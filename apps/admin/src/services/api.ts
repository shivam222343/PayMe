const API_URL = (
  import.meta.env.VITE_API_URL || 'https://payme-gd0r.onrender.com/api/v1'
).replace(/\/+$/, '');

const ADMIN_TOKEN_KEY = 'payme_admin_access_token';

export function getAdminAccessToken(): string | null {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAdminAccessToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(ADMIN_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}

async function adminRequest<T>(path: string, options: RequestInit & { auth?: boolean } = {}): Promise<T> {
  const { auth = false, headers, ...rest } = options;
  const merged: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(headers as Record<string, string> | undefined),
  };

  if (auth) {
    const token = getAdminAccessToken();
    if (token) {
      merged.Authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${API_URL}${path}`, { ...rest, headers: merged });
  const json = (await response.json()) as {
    success?: boolean;
    data?: T;
    error?: { code?: string; message?: string };
  };

  if (!response.ok || !json?.success) {
    if (response.status === 401) {
      setAdminAccessToken(null);
    }
    throw new Error(json?.error?.message ?? `Request failed (${response.status})`);
  }

  return json.data as T;
}

export interface SystemHealthResponse {
  success: boolean;
  data: {
    service: string;
    status: 'ok' | 'degraded';
    environment: string;
    timestamp: string;
    dependencies: {
      database: { status: 'up' | 'down'; latencyMs?: number };
      redis: { status: 'up' | 'down'; latencyMs?: number };
    };
    paymentProvider: {
      name: string;
      configured: boolean;
    };
  };
}

export interface AdminVoiceSettingsDto {
  configured: boolean;
  maskedKey: string | null;
  updatedAt: string | null;
  envFallbackConfigured: boolean;
}

export async function fetchSystemHealth(): Promise<SystemHealthResponse> {
  const response = await fetch(`${API_URL}/health`);
  const json = (await response.json()) as SystemHealthResponse;
  if (!json || !json.data) {
    throw new Error('Invalid health payload');
  }
  return json;
}

export function fetchAdminBootstrapStatus(): Promise<{ needsAdminSetup: boolean }> {
  return adminRequest<{ needsAdminSetup: boolean }>('/admin/bootstrap-status');
}

export async function bootstrapFirstAdmin(input: {
  name: string;
  phone: string;
  email?: string;
  password: string;
}): Promise<{ user: { id: string; name: string; role: string } }> {
  const res = await adminRequest<{
    user: { id: string; name: string; role: string };
    tokens: { accessToken: string };
  }>('/admin/bootstrap', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  setAdminAccessToken(res.tokens.accessToken);
  return { user: res.user };
}

export async function loginAdmin(input: {
  phone?: string;
  email?: string;
  password: string;
}): Promise<{ user: { id: string; name: string; role: string } }> {
  const res = await adminRequest<{
    user: { id: string; name: string; role: string };
    tokens: { accessToken: string };
  }>('/admin/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  setAdminAccessToken(res.tokens.accessToken);
  return { user: res.user };
}

export function fetchAdminVoiceSettings(): Promise<AdminVoiceSettingsDto> {
  return adminRequest<AdminVoiceSettingsDto>('/admin/voice-settings', { auth: true });
}

export function saveAdminVoiceSettings(apiKey: string): Promise<AdminVoiceSettingsDto> {
  return adminRequest<AdminVoiceSettingsDto>('/admin/voice-settings', {
    method: 'PUT',
    auth: true,
    body: JSON.stringify({ apiKey }),
  });
}

export function clearAdminVoiceSettings(): Promise<AdminVoiceSettingsDto> {
  return adminRequest<AdminVoiceSettingsDto>('/admin/voice-settings', {
    method: 'DELETE',
    auth: true,
  });
}
