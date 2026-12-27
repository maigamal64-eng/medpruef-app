import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';
import { clearSession, getStoredSession, setSessionToken, telegramSignInPending } from '@/lib/auth';
import { PENDING_TELEGRAM_LOGIN_KEY, TELEGRAM_TOKEN_HEAD_SCRIPT, readPendingTelegramLoginToken } from '@/lib/telegram-login';
import { scrubBrowserEvent } from '@/lib/sentry-scrub';
import { readFileSync } from 'node:fs';

const TOKEN = '00000000-0000-4000-8000-000000000022';
function store() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear(), key: () => null, length: 0 };
}
function tab(href: string) {
  const win = {
    location: { href }, sessionStorage: store(), localStorage: store(),
    history: { state: null, replaceState: (_s: unknown, _t: string, next: string) => { win.location.href = new URL(next, href).toString(); } },
    dispatchEvent: () => true, addEventListener: () => {},
  };
  return win as unknown as Window;
}
afterEach(() => vi.unstubAllGlobals());

describe('a Telegram link after its token left the address', () => {
  it('survives a reload: the middleware does not send it to the marketing page', async () => {
    const win = tab(`https://medpruf.com/?tg_token=${TOKEN}&utm_source=telegram`);
    new Function('window', TELEGRAM_TOKEN_HEAD_SCRIPT)(win);
    expect(win.location.href).not.toContain(TOKEN);
    const response = await middleware(new NextRequest(win.location.href));
    expect(response?.headers.get('location') ?? null).toBeNull();
    // The reload: a new document, the same tab store.
    const again = { ...tab(win.location.href), sessionStorage: win.sessionStorage } as unknown as Window;
    expect(readPendingTelegramLoginToken(again)).toBe(TOKEN);
  });
  it('an ordinary first visit still goes to the marketing page', async () => {
    const response = await middleware(new NextRequest('https://medpruf.com/'));
    expect(response?.headers.get('location')).toContain('/landing');
  });
  it('any other sign-in ends the waiting token', () => {
    const win = tab('https://medpruf.com/login');
    win.sessionStorage.setItem(PENDING_TELEGRAM_LOGIN_KEY, TOKEN);
    vi.stubGlobal('window', win); vi.stubGlobal('localStorage', win.localStorage); vi.stubGlobal('sessionStorage', win.sessionStorage);
    setSessionToken('signed.token');
    expect(readPendingTelegramLoginToken(win)).toBeNull();
    expect(getStoredSession()).toBeNull();
  });
  it('statistics wait for a signed-out learner only, in all three places', () => {
    const win = tab('https://medpruf.com/?tg_start=1');
    win.sessionStorage.setItem(PENDING_TELEGRAM_LOGIN_KEY, TOKEN);
    vi.stubGlobal('window', win); vi.stubGlobal('localStorage', win.localStorage); vi.stubGlobal('sessionStorage', win.sessionStorage);
    expect(telegramSignInPending()).toBe(true);
    win.localStorage.setItem('medpruef_session', JSON.stringify({ user: { id: 'u1' } }));
    expect(telegramSignInPending()).toBe(false);
    for (const file of ['PublicIntegrations', 'ConsentGatedAnalytics', 'TrackRouteChange']) {
      const source = readFileSync(`src/components/${file}.tsx`, 'utf8');
      expect(source).toContain('telegramSignInPending()');
      expect(source).not.toContain('readPendingTelegramLoginToken');
    }
  });
  it('signing out ends the waiting token, an expired session keeps it', () => {
    const win = tab('https://medpruf.com/');
    vi.stubGlobal('window', win); vi.stubGlobal('document', { cookie: '' }); vi.stubGlobal('localStorage', win.localStorage); vi.stubGlobal('sessionStorage', win.sessionStorage);
    win.sessionStorage.setItem(PENDING_TELEGRAM_LOGIN_KEY, TOKEN);
    clearSession();
    expect(readPendingTelegramLoginToken(win)).toBe(TOKEN);
    clearSession({ logout: true });
    expect(readPendingTelegramLoginToken(win)).toBeNull();
  });
  it('the support chat never waits for a token: it exists only for signed-in learners', () => {
    expect(readFileSync('src/components/IntercomMessenger.tsx', 'utf8')).not.toContain('readPendingTelegramLoginToken');
  });
  it('page load timings lose the token, plain and encoded, and nothing else', () => {
    const event = scrubBrowserEvent({
      transaction: '/',
      spans: [{ description: `https://medpruf.com/?tg_token=${TOKEN}&utm_source=telegram`, data: { url: `https://x.test/?u=%3Ftg_token%3D${TOKEN}%26a%3D1` } }],
      request: { url: `https://medpruf.com/?tg_token=${TOKEN}` },
      sdkProcessingMetadata: { live: TOKEN },
    });
    expect(JSON.stringify([event.spans, event.request])).not.toContain(TOKEN);
    expect(event.spans[0].description).toContain('utm_source=telegram');
    expect(event.spans[0].data.url).toContain('%26a%3D1');
    expect(event.sdkProcessingMetadata.live).toBe(TOKEN);
  });
});
