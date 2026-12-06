export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: any,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let companyId: string | null = localStorage.getItem('pg_company');
let onSessionLost: () => void = () => undefined;
let refreshing: Promise<AuthPayload | null> | null = null;

export interface Membership {
  company: { id: string; name: string; slug: string; brandColor: string; logoUrl: string | null; status: string };
  roles: { key: string; name: string }[];
  permissions: string[];
}
export interface AuthPayload {
  accessToken: string;
  user: { id: string; name: string; email: string };
  orgPermissions: string[];
  memberships: Membership[];
}

export const setCompanyId = (id: string | null) => {
  companyId = id;
  if (id) localStorage.setItem('pg_company', id);
  else localStorage.removeItem('pg_company');
};
export const setAccessToken = (t: string | null) => {
  accessToken = t;
};
export const setSessionLostHandler = (fn: () => void) => {
  onSessionLost = fn;
};

const messageOf = (body: any, fallback: string) => {
  const m = body?.message;
  return Array.isArray(m) ? m.join(', ') : typeof m === 'string' ? m : fallback;
};

export async function refreshSession(): Promise<AuthPayload | null> {
  refreshing ??= fetch('/api/auth/refresh', {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as AuthPayload;
      accessToken = data.accessToken;
      return data;
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function send(path: string, init: RequestInit, withCompany: boolean, retry = true): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (withCompany && companyId) headers.set('X-Company-Id', companyId);
  const res = await fetch(`/api${path}`, { ...init, headers, credentials: 'include' });
  if (res.status === 401 && retry && accessToken) {
    if (await refreshSession()) return send(path, init, withCompany, false);
    accessToken = null;
    onSessionLost();
  }
  return res;
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, messageOf(body, res.statusText || 'Request failed'), body);
  return body as T;
}

export interface Opts {
  /** Send X-Company-Id (default true). Set false for org-level endpoints. */
  company?: boolean;
}

export const api = {
  get: <T>(path: string, o: Opts = {}) => send(path, { method: 'GET' }, o.company !== false).then((r) => parse<T>(r)),
  post: <T>(path: string, body?: unknown, o: Opts = {}) =>
    send(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }, o.company !== false).then((r) => parse<T>(r)),
  patch: <T>(path: string, body: unknown, o: Opts = {}) =>
    send(path, { method: 'PATCH', body: JSON.stringify(body) }, o.company !== false).then((r) => parse<T>(r)),
  delete: (path: string, o: Opts = {}) => send(path, { method: 'DELETE' }, o.company !== false).then((r) => parse<void>(r)),
  async download(path: string, filename: string) {
    const res = await send(path, { method: 'GET' }, true);
    if (!res.ok) throw new ApiError(res.status, messageOf(await res.json().catch(() => null), 'Download failed'));
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },
};

export const publicApi = {
  get: async <T>(path: string) => parse<T>(await fetch(`/api${path}`)),
  post: async <T>(path: string, body: unknown) =>
    parse<T>(await fetch(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })),
};

export async function login(email: string, password: string): Promise<AuthPayload> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await parse<AuthPayload>(res);
  accessToken = data.accessToken;
  return data;
}

export async function logoutRequest() {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } }).catch(() => undefined);
  accessToken = null;
}
