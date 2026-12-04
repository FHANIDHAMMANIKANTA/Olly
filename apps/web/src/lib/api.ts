const metaEnv = (import.meta as unknown as { env?: Record<string, string> }).env;
export const API_ORIGIN = metaEnv?.VITE_API_URL?.replace(/\/$/, '') || '';
const rawBaseUrl = metaEnv?.BASE_URL || '/';
export const APP_BASE_PATH = rawBaseUrl === '/' ? '' : rawBaseUrl.replace(/\/$/, '');
const API_BASE = `${API_ORIGIN}/api`;

export function appPath(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${APP_BASE_PATH}${clean}`;
}

export function appUrl(path: string): string {
  return `${window.location.origin}${appPath(path)}`;
}

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message);
  }
}

let accessTokenMemory: string | null = sessionStorage.getItem('olly_token');
let activeWorkspaceMemory: string | null = localStorage.getItem('olly_workspace_id');

export function setAccessToken(token: string | null) {
  accessTokenMemory = token;
  if (token) {
    sessionStorage.setItem('olly_token', token);
  } else {
    sessionStorage.removeItem('olly_token');
  }
}

export function getAccessToken(): string | null {
  return accessTokenMemory;
}

export function setActiveWorkspaceId(id: string | null) {
  activeWorkspaceMemory = id;
  if (id) {
    localStorage.setItem('olly_workspace_id', id);
  } else {
    localStorage.removeItem('olly_workspace_id');
  }
}

export function getActiveWorkspaceId(): string | null {
  return activeWorkspaceMemory;
}

export async function apiFetchRaw(path: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  if (accessTokenMemory) {
    headers.set('Authorization', `Bearer ${accessTokenMemory}`);
  }
  if (activeWorkspaceMemory) {
    headers.set('x-workspace-id', activeWorkspaceMemory);
  }
  return fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { workspaceId?: string | null; skipAuthRefresh?: boolean } = {}
): Promise<T> {
  const { workspaceId, skipAuthRefresh, headers, body, ...rest } = options;
  const wsId = workspaceId !== undefined ? workspaceId : activeWorkspaceMemory;

  const finalHeaders = new Headers(headers);
  if (!(body instanceof FormData) && !finalHeaders.has('Content-Type')) {
    finalHeaders.set('Content-Type', 'application/json');
  }
  if (accessTokenMemory) {
    finalHeaders.set('Authorization', `Bearer ${accessTokenMemory}`);
  }
  if (wsId) {
    finalHeaders.set('x-workspace-id', wsId);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: finalHeaders,
    body,
    credentials: 'include',
  });

  if (res.status === 401 && !skipAuthRefresh && path !== '/auth/refresh' && path !== '/auth/login') {
    const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (refreshRes.ok) {
      const refreshJson = (await refreshRes.json()) as { data?: { accessToken?: string } };
      if (refreshJson.data?.accessToken) {
        setAccessToken(refreshJson.data.accessToken);
        return apiRequest<T>(path, { ...options, skipAuthRefresh: true });
      }
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const rawText = await res.text();
    if (!res.ok) {
      const looksLikeHtml = /^\s*</.test(rawText);
      const message = looksLikeHtml
        ? `API server unavailable (${res.status}). Configure VITE_API_URL to point to your deployed Olly API server.`
        : rawText;
      throw new ApiClientError(res.status, 'HTTP_ERROR', message);
    }
    return rawText as unknown as T;
  }

  const json = (await res.json()) as {
    success: boolean;
    data: T;
    error?: { code: string; message: string; details?: unknown };
  };

  if (!res.ok || !json.success) {
    throw new ApiClientError(
      res.status,
      json.error?.code || 'API_ERROR',
      json.error?.message || 'Request failed',
      json.error?.details
    );
  }

  return json.data;
}
