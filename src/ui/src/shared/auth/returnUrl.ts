const KEY = 'returnUrl';

/**
 * Where to go after sign-in, kept in this tab only. Only same-origin relative addresses survive:
 * `//host`, `/\host` and absolute URLs would turn sign-in into an open redirect.
 */
function safeReturnUrl(value: string): string {
  if (!value.startsWith('/')) return '/';
  // `//` alone is not a URL at all.
  if (!URL.canParse(value, window.location.origin)) return '/';
  const url = new URL(value, window.location.origin);
  const path = url.pathname + url.search + url.hash;
  return url.origin === window.location.origin && !path.startsWith('//') ? path : '/';
}

export function saveReturnUrl(): void {
  const { pathname, search, hash } = window.location;
  const current = safeReturnUrl(pathname + search + hash);
  if (current === '/') sessionStorage.removeItem(KEY);
  else sessionStorage.setItem(KEY, current);
}

export function takeReturnUrl(): string {
  const saved = sessionStorage.getItem(KEY) ?? '/';
  sessionStorage.removeItem(KEY);
  return safeReturnUrl(saved);
}
