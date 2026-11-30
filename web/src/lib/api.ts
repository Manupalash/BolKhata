/** Thin fetch wrapper. The browser only ever talks to our own server; no AI keys here. */
import { safeStorage } from './storage';

export class ApiError extends Error {
  constructor(message: string, public code: string, public status: number, public details?: unknown) {
    super(message);
  }
}

let token = safeStorage.get('bk-token');
let onUnauthorized: () => void = () => {};

export function setToken(value: string | null): void {
  token = value;
  safeStorage.set('bk-token', value);
}
export const hasToken = () => token !== null;
export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

export async function api<T>(path: string, options: { method?: string; json?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (options.json !== undefined) headers['content-type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? (options.json !== undefined || options.form ? 'POST' : 'GET'),
      headers,
      body: options.form ?? (options.json !== undefined ? JSON.stringify(options.json) : undefined),
      // The server gives providers 10 s (twice if it must retry); never hang forever.
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check the connection and try again.', 'NETWORK', 0);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login') onUnauthorized();
    throw new ApiError(data?.error ?? `Request failed (${response.status})`, data?.code ?? 'ERROR', response.status, data?.details);
  }
  return data as T;
}
