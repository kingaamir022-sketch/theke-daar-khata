import type { AppState } from './types';
import { pkStamp } from './types';
import { waNumber } from './logic';
import { isHttpsUrl, sanitizeStateForExport } from './security';

/**
 * Cloud sync (Supabase) + WhatsApp Business Cloud API (Mode B).
 * Both activate ONLY with the user's own credentials from Settings.
 * Without them the app is fully local-first and honestly reports
 * "not connected" — a sent/synced status is never faked.
 */
export interface SyncStatus { connected: boolean; pendingChanges: number; message: string }
export function syncStatus(supabaseUrl: string, supabaseAnonKey: string, pendingChanges: number, lastSyncAt?: string): SyncStatus {
  if (!supabaseUrl || !supabaseAnonKey) {
    return { connected: false, pendingChanges, message: 'Cloud sync band hai — Supabase project URL/key Settings mein dein. Data is phone/PC par mehfooz hai (offline).' };
  }
  return {
    connected: true, pendingChanges,
    message: lastSyncAt
      ? `Supabase keys mojood hain. Aakhri sync: ${pkStamp(lastSyncAt)}. "Sync now" dabayein.`
      : 'Supabase keys mojood hain. Pehli sync ke liye "Sync now" dabayein (schema.sql pehle Supabase mein chalana zaroori hai).',
  };
}

const cleanUrl = (u: string) => u.trim().replace(/\/+$/, '');
function sbHeaders(anonKey: string) {
  return { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' };
}
export interface SyncResult { ok: boolean; direction?: 'push' | 'pull' | 'none'; state?: AppState; message: string }

/**
 * Real Supabase sync of the whole app state as one JSON snapshot row in
 * public.app_state (see supabase/schema.sql), last-write-wins by updatedAt,
 * with the audit log carried inside the snapshot. Requires the user's own
 * Supabase project with schema.sql applied; errors are reported as-is.
 */
export async function supabaseSync(state: AppState): Promise<SyncResult> {
  const url = cleanUrl(state.settings.supabaseUrl);
  const key = state.settings.supabaseAnonKey.trim();
  if (!url || !key) return { ok: false, message: 'Supabase URL/key nahi hai — sync nahi hua, data local mehfooz hai.' };
  // Cleartext (http) par hisaab/token kabhi nahi bhejna.
  if (!isHttpsUrl(url)) return { ok: false, message: 'Supabase URL https:// se shuru hona chahiye — sync nahi hua, data local mehfooz hai.' };
  try {
    const getRes = await fetch(`${url}/rest/v1/app_state?id=eq.main&select=state,updated_at`, { headers: sbHeaders(key) });
    if (!getRes.ok) return { ok: false, message: `Supabase se parhna fail (${getRes.status}): ${(await getRes.text()).slice(0, 200)}` };
    const rows = await getRes.json() as { state: AppState; updated_at: string }[];
    const remote = rows[0];
    const localAt = state.updatedAt ?? '';
    if (remote && remote.updated_at > localAt && remote.state) {
      return { ok: true, direction: 'pull', state: remote.state, message: 'Cloud se naya data mil gaya (pull).' };
    }
    if (remote && remote.updated_at === localAt) {
      return { ok: true, direction: 'none', message: 'Data pehle se sync hai.' };
    }
    const now = new Date().toISOString();
    const pushRes = await fetch(`${url}/rest/v1/app_state`, {
      method: 'POST',
      headers: { ...sbHeaders(key), Prefer: 'resolution=merge-duplicates' },
      // Secrets (PIN hash/token/key) cloud par kabhi nahi jate.
      body: JSON.stringify({ id: 'main', state: { ...sanitizeStateForExport(state), updatedAt: now, lastSyncAt: now, pendingChanges: 0 }, updated_at: now }),
    });
    if (!pushRes.ok) return { ok: false, message: `Supabase par bhejna fail (${pushRes.status}): ${(await pushRes.text()).slice(0, 200)}` };
    return { ok: true, direction: 'push', message: 'Data cloud par bhej diya (push).' };
  } catch (e) {
    return { ok: false, message: `Sync fail — internet/Supabase check karein: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/* ---------- WhatsApp Business Cloud API (Mode B, official Meta API only) ---------- */
export interface WaApiResult { ok: boolean; messageId?: string; message: string }
export async function sendWhatsAppApi(token: string, phoneNumberId: string, phone: string, text: string): Promise<WaApiResult> {
  if (!token || !phoneNumberId) {
    return { ok: false, message: 'WhatsApp API token / phone-number-id Settings mein nahi hai — message NAHI bheja gaya.' };
  }
  const to = waNumber(phone);
  if (!to) return { ok: false, message: 'Number nahi hai — message NAHI bheja gaya.' };
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: text } }),
    });
    const data = await res.json().catch(() => ({})) as { messages?: { id: string }[]; error?: { message?: string } };
    if (!res.ok) return { ok: false, message: `WhatsApp API fail (${res.status}): ${data.error?.message ?? 'unknown error'} — message NAHI bheja gaya.` };
    return { ok: true, messageId: data.messages?.[0]?.id, message: 'WhatsApp API se bhej diya.' };
  } catch (e) {
    return { ok: false, message: `WhatsApp API fail: ${e instanceof Error ? e.message : String(e)} — message NAHI bheja gaya.` };
  }
}
