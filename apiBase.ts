export const DEFAULT_DESKTOP_API_BASE_URL = 'https://carrasco-studio.local';

export function isDesktopApp(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
  };
  return Boolean(win.__TAURI__ || win.__TAURI_INTERNALS__);
}

export function resolveApiUrl(
  path: string,
  options?: { desktop?: boolean; baseUrl?: string }
): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const desktop = options?.desktop ?? isDesktopApp();
  if (!desktop) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const envBase =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
          ?.VITE_API_BASE_URL
      : undefined;
  const rawBase = options?.baseUrl || envBase || DEFAULT_DESKTOP_API_BASE_URL;
  const cleanBase = String(rawBase).replace(/\/+$/, '');
  return `${cleanBase}${normalizedPath}`;
}
