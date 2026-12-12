import type { LiveTab, SkipReason } from './model';

const SENSITIVE_KEY =
  /^(access|refresh|id|auth|session|csrf|xsrf|api|reset|invite|magic|login|oauth|bearer|security|verification|client)?[-_]?(token|secret|password|passwd|pwd|passcode|otp|jwt|signature|sig|credential|credentials|apikey|key|sid|sessionid|code|ticket|assertion|hmac)$/i;
const SENSITIVE_EXACT = /^(email|e-mail|phone|user|username|samlresponse|samlrequest|relaystate|x-amz-.*|x-goog-.*|awsaccesskeyid|authuser|nonce)$/i;
const TRACKING = /^(utm_[a-z_]+|gclid|fbclid|msclkid|dclid|mc_eid|igshid)$/i;
const MAX_URL = 8192;

export function parseUrl(raw: string): URL | null {
  try { return new URL(raw); } catch { return null; }
}

export const isWebUrl = (raw: string): boolean => {
  const u = parseUrl(raw);
  return !!u && (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '';
};

export function hostOf(raw: string): string {
  return (parseUrl(raw)?.hostname ?? '').replace(/^www\./, '');
}

/** Accepts "example.com", "https://example.com/x" or "*.example.com" and returns a bare host. */
export function normalizeSite(input: string): string | null {
  const text = input.trim().toLowerCase().replace(/^\*\./, '');
  if (!text) return null;
  const u = parseUrl(/^[a-z]+:\/\//.test(text) ? text : `https://${text}`);
  if (!u || !/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^www\./, '');
  if (host === 'localhost' || /^\d+(\.\d+){3}$/.test(host)) return host;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

export function matchesSite(host: string, sites: readonly string[]): boolean {
  const h = host.replace(/^www\./, '').toLowerCase();
  return sites.some((s) => h === s || h.endsWith(`.${s}`));
}

function fragmentParams(u: URL): URLSearchParams | null {
  const f = u.hash.slice(1);
  return /^[^/?&=]+=/.test(f) ? new URLSearchParams(f) : null;
}

/** Links that only make sense inside one sign-in attempt, or that carry a credential. */
export function isSignInLink(u: URL): boolean {
  if (u.username || u.password) return true;
  const names = new Set([...u.searchParams.keys(), ...(fragmentParams(u)?.keys() ?? [])].map((k) => k.toLowerCase()));
  const has = (...k: string[]) => k.some((x) => names.has(x));
  if (has('access_token', 'id_token', 'refresh_token', 'samlresponse', 'oauth_verifier')) return true;
  if (has('code') && has('state')) return true;
  const callbackPath = /(^|\/)(oauth2?|callback|signin-oidc|saml2?|sso|acs|magic-?link|reset-?password|password-?reset|verify-?email|confirm-?email)(\/|$)/i.test(u.pathname);
  return callbackPath && has('code', 'token', 'ticket', 'state', 'key', 'oauth_token', 'signature', 'otp');
}

export function skipReason(tab: Pick<LiveTab, 'url' | 'private'>, excludedSites: readonly string[]): SkipReason | null {
  if (tab.private) return 'private';
  if (!tab.url) return 'blank';
  if (tab.url.length > MAX_URL) return 'too-long';
  const u = parseUrl(tab.url);
  if (!u) return 'unsupported-scheme';
  switch (u.protocol) {
    case 'http:': case 'https:': break;
    case 'chrome-extension:': case 'moz-extension:': case 'extension:': return 'extension-page';
    case 'chrome:': case 'edge:': case 'about:': case 'chrome-untrusted:': case 'devtools:': case 'view-source:': case 'resource:':
      return u.href === 'about:blank' ? 'blank' : 'browser-page';
    case 'file:': return 'local-file';
    case 'data:': case 'blob:': case 'javascript:': return 'data-scheme';
    default: return 'unsupported-scheme';
  }
  if (matchesSite(u.hostname, excludedSites)) return 'excluded-site';
  return isSignInLink(u) ? 'sign-in-link' : null;
}

/**
 * Identity used only to compare addresses. It keeps path, fragment and query order and values.
 * URL already lowercases the host and drops default ports; we only drop advertising parameters.
 */
export function canonicalUrl(raw: string): string {
  const u = parseUrl(raw);
  if (!u) return raw;
  if (!u.search) return u.href;
  const kept = u.search.slice(1).split('&').filter((p) => p && !TRACKING.test(decode(p.split('=')[0] ?? '')));
  u.search = kept.length ? `?${kept.join('&')}` : '';
  return u.href;
}

function decode(s: string): string { try { return decodeURIComponent(s); } catch { return s; } }

const looksSecret = (v: string): boolean => v.length >= 32 && /[0-9]/.test(v) && /[a-z]/i.test(v) && !/[\s]/.test(v);
export const isSensitiveParam = (key: string, value: string): boolean =>
  SENSITIVE_KEY.test(key) || SENSITIVE_EXACT.test(key) || looksSecret(value);

/** Drops sensitive query and fragment values. Used for exports and anything shown on screen. */
export function redactUrl(raw: string): { url: string; redacted: boolean } {
  const u = parseUrl(raw);
  if (!u) return { url: raw, redacted: false };
  let redacted = !!(u.username || u.password);
  u.username = ''; u.password = '';
  const strip = (text: string) => text.split('&').filter((p) => {
    const [k = '', ...v] = p.split('=');
    const bad = isSensitiveParam(decode(k), decode(v.join('=')));
    if (bad) redacted = true;
    return p && !bad;
  }).join('&');
  if (u.search) { const q = strip(u.search.slice(1)); u.search = q ? `?${q}` : ''; }
  if (fragmentParams(u)) { const f = strip(u.hash.slice(1)); u.hash = f ? `#${f}` : ''; }
  return { url: u.href, redacted };
}

export function displayUrl(raw: string): string {
  const { url, redacted } = redactUrl(raw);
  const u = parseUrl(url);
  if (!u) return raw.slice(0, 200);
  const path = u.pathname === '/' ? '' : decode(u.pathname);
  return `${u.host.replace(/^www\./, '')}${path}${decode(u.search)}${decode(u.hash)}${redacted ? ' (private part hidden)' : ''}`;
}

export const SKIP_TEXT: Record<SkipReason, string> = {
  private: 'Private window',
  'browser-page': 'Browser page',
  'extension-page': 'Extension page',
  'local-file': 'Local file',
  'data-scheme': 'Generated page',
  'unsupported-scheme': 'Address type can’t be reopened',
  'sign-in-link': 'Sign-in link',
  'excluded-site': 'Site you excluded',
  blank: 'Blank tab',
  disappeared: 'Closed while saving',
  'too-long': 'Address too long',
};
