import { describe, expect, it } from 'vitest';
import { buildCloudDoc, cloudDocPath, decideSync, GOOGLE_PROVIDER_PARAMS, hasRealData, parseCloudDoc, type CloudDoc } from '../src/lib/gmailSync';
import { demoState, emptyState } from '../src/lib/store';
import type { AppState } from '../src/lib/types';

const real = (updatedAt: string): AppState => {
  const s = demoState(); s.demo = false; s.updatedAt = updatedAt; return s;
};
const cloud = (updatedAt: string): CloudDoc => ({
  stateJson: JSON.stringify(real(updatedAt)), updatedAt, device: 'Android phone', appVersion: '1.6.0',
});

describe('Gmail sync faisla (conflict-safe)', () => {
  it('cloud khali + local asal data = push (pehli dafa chadh jaye)', () => {
    expect(decideSync({ local: real('2026-12-17T10:00:00Z'), cloud: null, lastSyncedAt: null })).toBe('push');
  });
  it('cloud khali + demo/khali = none (demo cloud par nahi chadhta)', () => {
    expect(decideSync({ local: demoState(), cloud: null, lastSyncedAt: null })).toBe('none');
    expect(decideSync({ local: emptyState(), cloud: null, lastSyncedAt: null })).toBe('none');
  });
  it('cloud data + local demo/khali = pull (doosra device, wahi data)', () => {
    expect(decideSync({ local: demoState(), cloud: cloud('2026-12-17T10:00:00Z'), lastSyncedAt: null })).toBe('pull');
    expect(decideSync({ local: emptyState(), cloud: cloud('2026-12-17T10:00:00Z'), lastSyncedAt: null })).toBe('pull');
  });
  it('pehli dafa dono taraf asal data = conflict (khamoshi se overwrite nahi)', () => {
    expect(decideSync({
      local: real('2026-12-17T11:00:00Z'), cloud: cloud('2026-12-17T10:00:00Z'), lastSyncedAt: null,
    })).toBe('conflict');
  });
  it('sirf cloud badla = pull, sirf local badla = push, dono = conflict, koi nahi = none', () => {
    const base = '2026-12-17T10:00:00Z';
    expect(decideSync({ local: real(base), cloud: cloud('2026-12-17T12:00:00Z'), lastSyncedAt: base })).toBe('pull');
    expect(decideSync({ local: real('2026-12-17T12:00:00Z'), cloud: cloud(base), lastSyncedAt: base })).toBe('push');
    expect(decideSync({ local: real('2026-12-17T12:00:00Z'), cloud: cloud('2026-12-17T13:00:00Z'), lastSyncedAt: base })).toBe('conflict');
    expect(decideSync({ local: real(base), cloud: cloud(base), lastSyncedAt: base })).toBe('none');
  });
  it('hasRealData: demo false, asal true, khali false', () => {
    expect(hasRealData(demoState())).toBe(false);
    expect(hasRealData(real('2026-12-17T10:00:00Z'))).toBe(true);
    expect(hasRealData(emptyState())).toBe(false);
  });
});

describe('Cloud doc: secrets kabhi nahi, hisaab poora', () => {
  it('PIN hash / WhatsApp token / Supabase key strip, workers mehfooz', () => {
    const s = real('2026-12-17T10:00:00Z');
    s.settings.pinHash = 'SECRET-PIN-HASH';
    s.settings.rolePins = { owner: 'SECRET-OWNER', munshi: 'SECRET-MUNSHI', viewer: '' };
    s.settings.whatsappApiToken = 'SECRET-WA-TOKEN';
    s.settings.supabaseAnonKey = 'SECRET-SB-KEY';
    const built = buildCloudDoc(s, 'Android phone', '1.6.0');
    expect('doc' in built).toBe(true);
    if ('doc' in built) {
      expect(built.doc.stateJson).not.toContain('SECRET-');
      expect(built.doc.updatedAt).toBe('2026-12-17T10:00:00Z');
      const back = parseCloudDoc(built.doc);
      expect(back?.workers.length).toBe(s.workers.length);
      expect(back?.settings.pinHash).toBe('');
      expect(back?.appOwner.email).toBe('kingaamir022@gmail.com');
    }
    // Asal state change nahi hui
    expect(s.settings.pinHash).toBe('SECRET-PIN-HASH');
  });
  it('kharab cloud data = null (aadha hisaab kabhi nahi)', () => {
    expect(parseCloudDoc(null)).toBeNull();
    expect(parseCloudDoc({ stateJson: '{bad json', updatedAt: '', device: '', appVersion: '' })).toBeNull();
    expect(parseCloudDoc({ stateJson: '{"workers":1}', updatedAt: '', device: '', appVersion: '' })).toBeNull();
  });
  it('boht bara data (tasveerein) = saaf error, push nahi', () => {
    const s = real('2026-12-17T10:00:00Z');
    s.sitePhotos = [{ id: 'p1', projectId: 'x', date: '2026-12-17', caption: '', photo: 'data:image/jpeg;base64,' + 'A'.repeat(1_100_000) }];
    const built = buildCloudDoc(s, 'PC app', '1.6.0');
    expect('error' in built).toBe(true);
  });
});

describe('koi bhi Gmail login — owner tak mehdood nahi (v1.6.2)', () => {
  it('provider par domain rok (hd) ya ek Gmail fix (login_hint) nahi', () => {
    expect(GOOGLE_PROVIDER_PARAMS.hd).toBeUndefined();
    expect(GOOGLE_PROVIDER_PARAMS.login_hint).toBeUndefined();
    expect(GOOGLE_PROVIDER_PARAMS.prompt).toBe('select_account');
  });
  it('har Gmail (uid) ka data alag users/{uid} doc mein', () => {
    expect(cloudDocPath('uid-aamir')).toBe('users/uid-aamir/state/main');
    expect(cloudDocPath('uid-doosra-banda')).toBe('users/uid-doosra-banda/state/main');
    expect(cloudDocPath('uid-aamir')).not.toBe(cloudDocPath('uid-doosra-banda'));
  });
});

import { gmailErrorMessage, REDIRECT_FALLBACK_CODES } from '../src/lib/gmailSync';
describe('v1.7.1 Gmail login error mapping + redirect fallback', () => {
  it('har error ka Urdu matlab + asal code dikhta hai', () => {
    expect(gmailErrorMessage({ code: 'auth/unauthorized-domain' })).toContain('auth/unauthorized-domain');
    expect(gmailErrorMessage({ code: 'auth/network-request-failed' })).toContain('Internet nahi');
    expect(gmailErrorMessage({ code: 'auth/operation-not-allowed' })).toContain('auth/operation-not-allowed');
    expect(gmailErrorMessage(new Error('x'))).not.toContain('undefined');
  });
  it('popup rukne wale code redirect par jate hain', () => {
    for (const c of ['auth/popup-blocked','auth/popup-closed-by-user','auth/internal-error','auth/web-storage-unsupported'])
      expect(REDIRECT_FALLBACK_CODES).toContain(c);
    expect(REDIRECT_FALLBACK_CODES).not.toContain('auth/unauthorized-domain');
  });
});

import { ONLINE_APP_URL, isAuthDomainHost, needsHostingLink } from '../src/lib/gmailSync';
describe('v1.7.2 Firebase Hosting login link', () => {
  it('online link web.app hai (authDomain ke saath ek domain)', () => {
    expect(ONLINE_APP_URL).toBe('https://theke-daar-khata.web.app/');
    expect(isAuthDomainHost('theke-daar-khata.web.app')).toBe(true);
    expect(isAuthDomainHost('theke-daar-khata.firebaseapp.com')).toBe(true);
    expect(isAuthDomainHost('kingaamir022-sketch.github.io')).toBe(false);
  });
  it('github.io par naye link ka button, web.app/file par nahi', () => {
    expect(needsHostingLink('kingaamir022-sketch.github.io')).toBe(true);
    expect(needsHostingLink('theke-daar-khata.web.app')).toBe(false);
    expect(needsHostingLink('', 'file:')).toBe(false);
  });
  it('cross-domain internal-error par naye link ka saaf paigham', () => {
    const m = gmailErrorMessage({ code: 'auth/internal-error' }, 'kingaamir022-sketch.github.io');
    expect(m).toContain('theke-daar-khata.web.app');
    expect(m).toContain('auth/internal-error');
    expect(gmailErrorMessage({ code: 'auth/internal-error' }, 'theke-daar-khata.web.app'))
      .not.toContain('purane link');
  });
});
