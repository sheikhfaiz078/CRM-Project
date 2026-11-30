const BASE = 'http://crm.invalid';

/**
 * Only same-site paths are allowed as a post-sign-in destination (no open redirects). The value is
 * parsed the way a browser parses it, so tricks like "/\t/evil.example" (browsers drop the tab and
 * read "//evil.example") or "javascript:" are caught.
 */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith('/')) return '/';
  try {
    const url = new URL(value, BASE);
    return url.origin === BASE ? `${url.pathname}${url.search}${url.hash}` : '/';
  } catch {
    return '/';
  }
}
