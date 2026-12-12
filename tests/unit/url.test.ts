import { describe, expect, test } from 'vitest';
import { canonicalUrl, displayUrl, isSignInLink, matchesSite, normalizeSite, redactUrl, skipReason } from '../../src/domain/url';

const why = (url: string, sites: string[] = [], priv = false) => skipReason({ url, private: priv }, sites);
describe('which tabs can be saved', () => {
  test.each([
    ['https://a.example/', null], ['http://a.example/x', null], ['chrome://settings', 'browser-page'], ['edge://flags', 'browser-page'], ['about:config', 'browser-page'],
    ['about:blank', 'blank'], ['', 'blank'], ['file:///etc/hosts', 'local-file'], ['data:text/html,hi', 'data-scheme'], ['blob:https://a.example/1', 'data-scheme'],
    ['javascript:alert(1)', 'data-scheme'], ['chrome-extension://abc/x.html', 'extension-page'], ['moz-extension://abc/x.html', 'extension-page'], ['view-source:https://a.example', 'browser-page'],
    ['ftp://a.example/x', 'unsupported-scheme'], ['not a url', 'unsupported-scheme'],
    ['https://a.example/oauth/callback?code=1&state=2', 'sign-in-link'], ['https://a.example/#access_token=abc', 'sign-in-link'], ['https://u:p@a.example/', 'sign-in-link'],
    ['https://a.example/reset-password?token=1', 'sign-in-link'], ['https://a.example/issues?state=open', null], ['https://a.example/callback-functions', null],
  ])('%s -> %s', (url, want) => expect(why(url)).toBe(want));
  test('private and excluded', () => {
    expect(why('https://a.example/', [], true)).toBe('private');
    expect(why('https://mail.a.example/', ['a.example'])).toBe('excluded-site');
    expect(why('https://nota.example/', ['a.example'])).toBeNull();
  });
  test('an address too long to keep is refused', () => expect(why(`https://a.example/${'x'.repeat(9000)}`)).toBe('too-long'));
});
test('canonical form keeps fragments, paths and query meaning', () => {
  expect(canonicalUrl('HTTPS://A.example:443/x?utm_source=q&b=2&a=1#s')).toBe('https://a.example/x?b=2&a=1#s');
  expect(canonicalUrl('https://a.example/x#1')).not.toBe(canonicalUrl('https://a.example/x#2'));
  expect(canonicalUrl('https://a.example/x/')).not.toBe(canonicalUrl('https://a.example/x'));
  expect(canonicalUrl('https://a.example/x?q=A')).not.toBe(canonicalUrl('https://a.example/x?q=a'));
});
test('redaction drops secrets and keeps ordinary values', () => {
  expect(redactUrl('https://a.example/w?v=42&token=abc&email=x@y.z')).toEqual({ url: 'https://a.example/w?v=42', redacted: true });
  expect(redactUrl('https://a.example/w?v=42#t=9')).toEqual({ url: 'https://a.example/w?v=42#t=9', redacted: false });
  expect(redactUrl('https://a.example/#key=abc').url).toBe('https://a.example/');
  expect(displayUrl('https://www.a.example/w?api_key=SECRET')).toBe('a.example/w (private part hidden)');
  expect(redactUrl('https://a.example/?x=9f8e7d6c5b4a39281706f5e4d3c2b1a0').redacted).toBe(true);
});
test('sites', () => {
  expect(normalizeSite(' https://WWW.Bank.example/login ')).toBe('bank.example');
  expect(normalizeSite('*.bank.example')).toBe('bank.example');
  expect(normalizeSite('nope')).toBeNull(); expect(normalizeSite('')).toBeNull(); expect(normalizeSite('ftp://x.y')).toBeNull();
  expect(matchesSite('bank.example', ['bank.example'])).toBe(true);
  expect(isSignInLink(new URL('https://a.example/verify-email?key=1'))).toBe(true);
});
