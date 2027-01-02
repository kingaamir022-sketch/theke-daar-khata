import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppState, Attendance, AttStatus, MsgLang, QuotationItem, Role, TemplateKey, Worker, WorkerType } from './lib/types';
import { EXPENSE_CATEGORIES } from './lib/types';
import { pkDateOf, pkStamp, PK_TZ, uid, today } from './lib/types';
import { activeOwners, activeWorkers, actorLabel, ageingReport, appOwnerOf, applyAppOwnerChange, canChangeAppOwner, isValidEmail, ownerSignatureLine, signatureName, applyAttendanceEdit, applyBackfillPlan, applyBatchAttendance, attendanceAmount, attendanceDayTotal, budgetVsActual, buildLedgerRows, buildMessage, buildPayRun, defaultBatchRows, escHtml, fmtDateWeek, fmtDihaadi, fmtRs, isPayRunLocked, laborTotals, musterCode, musterRoll, otHourRate, planBackfill, planBatchAttendance, projectTotals, queueProgress, siteSummary, resolveSiteId, siteWorkers, isMalikWorker, malikNameMatch, needsOwnerApproval, needsAbsentReason, isPresentStatus, isGairHaazirStatus, dayAttendanceGroups, pendingApprovals, addApprovalRequest, decideApproval, moveWorkerToSite, findDuplicateWorker, findLikelyDuplicate, existingWorkersForSite, addWorkerToSite, otherSiteNames, duplicateWorkerGroups, mergeAllDuplicateWorkers, sharedExpensesOf, sharedExpenseTotal, rateForDate, removedItems, resolveAttendanceRate, retentionFor, stockSummary, sum, toCsv, undoBatchAttendance, voidAttendanceBatch, waLink, waNumber, weekdayName, weekRange, workerLedger, type BackfillMode, type BatchAttRow, type BatchAttStatus } from './lib/logic';
import { demoState, emptyState, listAutoBackups, loadAutoBackup, loadState, loadUidBackup, normalizeState, saveState, saveUidBackup } from './lib/store';
import { buildCloudDoc, decideSync, deviceLabel, fetchCloudDoc, hasRealData, loadSyncMeta, parseCloudDoc, pushCloudDoc, saveSyncMeta, signInWithGmail, signOutGmail, watchGmailUser, watchCloudDoc, needsHostingLink, ONLINE_APP_URL, signUpWithEmail, signInWithEmail, resendVerification, refreshVerification, sendPasswordReset, passwordStrength, needsEmailVerification, type CloudDoc, type GmailUser, type SyncPhase } from './lib/gmailSync';
import { sendWhatsAppApi, supabaseSync, syncStatus } from './lib/sync';
import { can, dueReminders, installmentStatus, kindForAction, monthlyReport, parseVoiceEntry, quotationTotals, type VoiceDraft } from './lib/phase23';
import { t } from './lib/i18n';
import { APP_VERSION, checkForUpdate, currentPlatform, mergeUpdateCheck, resolveUpdateDownload, sanitizeCachedUpdate, shouldShowUpdateBanner, UPDATE_CHECK_INTERVAL_MS, type UpdateInfo } from './lib/version';
import { canOpenUpdateUrl, chooseInstallFlow } from './lib/installer';
import { buildExcelBytes, parseExcelRestore } from './lib/excel';
import { clearPinLock, decryptBackup, encryptBackup, hashPinSecure, isEncryptedBackup, loadPinLock, mergeRestoredSecrets, pinLockRemainingMs, registerPinFailure, safeLogoSrc, sanitizeStateForExport, savePinLock, verifyPin } from './lib/security';
import { Icon, Logo, Avatar } from './icons';
import { clearOutboxThrough, enqueueOutbox, makeBackupEnvelope, matchesSearch, verifyBackupData } from './lib/reliability';
import { deviceUnlockSupport, registerDeviceUnlock, sealAuditEntry, verifyAuditChain, verifyDeviceUnlock, verifySbom, type DeviceUnlockSupport, type Sbom } from './lib/hifazat';
import { FEATURE_FLAGS, ROLLOUT_STEPS, clearHealth, deviceBucketId, flagByKey, flagState, healthSummary, isFlagEnabled, readHealth, recordHealth } from './lib/rollout';

type Tab = 'sites' | 'home' | 'attendance' | 'money' | 'people' | 'report' | 'settings' | 'send' | 'quotation';
const CAT_UR: Record<string, string> = { Cement: 'سیمنٹ', Steel: 'سریا', Sand: 'ریت', Bricks: 'اینٹیں', Transport: 'ٹرانسپورٹ', 'Tea/Food': 'چائے/کھانا', Other: 'دیگر' };
const catLabel = (cat: string, lang: string) => lang === 'ur' ? `${CAT_UR[cat] ?? cat} (${cat})` : cat;
const num = (v: string) => Math.max(0, Math.round(Number(v) || 0));
function download(name: string, content: string, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function downloadBytes(name: string, bytes: Uint8Array, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const saveExcel = (state: AppState) => downloadBytes(
  `theke-daar-khata-${today()}.xlsx`, buildExcelBytes(state),
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
function printHtml(title: string, body: string) {
  // noopener nahi: about:blank par likhna hai, body escaped hai.
  const opened = window.open('', '_blank');
  if (!opened) { window.print(); return; }
  const w: Window = opened;
  // Title escape + koi inline script nahi (CSP/XSS hifazat); print opener se.
  w.document.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>${escHtml(title)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Noto+Nastaliq+Urdu&family=Noto+Naskh+Arabic:wght@400;700&display=swap" rel="stylesheet">
  <style>body{font-family:'Noto Naskh Arabic',sans-serif;font-size:20px;padding:24px;color:#0F172A}
  h1{font-family:'Noto Nastaliq Urdu',serif;color:#0F766E}table{width:100%;border-collapse:collapse}
  td,th{border-bottom:1px solid #ccc;padding:8px;text-align:right}.big{font-size:30px;font-weight:800}</style></head>
  <body>${body}</body></html>`);
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch { /* user khud print kar sakta hai */ } }, 500);
}

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  // Site-first (user order v1.7.9): pehle SITES ki list, jis site par
  // click karein woh khule, andar sirf usi site ka sab kuch.
  const [tab, setTabRaw] = useState<Tab>('sites');
  const [siteOpened, setSiteOpened] = useState(false);
  const [lastRefresh, setLastRefresh] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const setTab = (v: Tab) => { setTabRaw(v); history.replaceState(null, '', '#' + v); };
  const [siteId, setSiteIdRaw] = useState<string>(() => { try { return localStorage.getItem('tdk-site-id') ?? ''; } catch { return ''; } });
  const setSiteId = (v: string) => { setSiteIdRaw(v); try { localStorage.setItem('tdk-site-id', v); } catch { /* ignore */ } };
  const [peopleForm, setPeopleForm] = useState<'' | 'owner' | 'site' | 'worker'>('');
  const [unlocked, setUnlocked] = useState(false);
  const [toast, setToast] = useState('');
  const [undoFn, setUndoFn] = useState<(() => void) | null>(null);
  const [tick, setTick] = useState(false);
  const [role, setRole] = useState<Role>('owner');
  const [roleChosen, setRoleChosen] = useState(false);
  const [loginGateDone, setLoginGateDone] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [ledgerPerson, setLedgerPerson] = useState<string>('');
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(() => {
    // Purani install ka cached "update" banner update ke baad chipka na rahe:
    // cached version current se nayi na ho to foran "latest" kar do.
    try { const raw = localStorage.getItem('tdk-update-info'); return raw ? sanitizeCachedUpdate(JSON.parse(raw) as UpdateInfo) : null; }
    catch { return null; }
  });
  const [updateDismissed, setUpdateDismissed] = useState(false);
  // Gmail login + per-Gmail cloud sync (v1.6.0). Login forced nahi.
  const [gmailUser, setGmailUser] = useState<GmailUser | null>(null);
  const [syncPhase, setSyncPhase] = useState<SyncPhase>('no-login');
  const [gmailLastSync, setGmailLastSync] = useState('');
  const [gmailConflict, setGmailConflict] = useState<CloudDoc | null>(null);
  const [gmailBusy, setGmailBusy] = useState(false);
  const stateRef = useRef<AppState | null>(null);
  const gmailRef = useRef<GmailUser | null>(null);
  const syncingRef = useRef(false);
  const conflictRef = useRef(false);
  const pushTimer = useRef<number>(0);
  // Pull-to-refresh ka touch point. Yeh hook hamesha upar rahega —
  // PIN/login screen ke baad wala hook React ko crash kar deta tha
  // ("Rendered more hooks") aur PIN ke baad white screen aati thi.
  const pullRef = useRef<number | null>(null);
  useEffect(() => { stateRef.current = state; }, [state]);

  // Update notification (user rule 2026-12-16, mukammal set v1.6.1):
  // app khulte hi HAR dafa check (6 ghante wali rok khatam — usi se banner
  // der se aata tha), internet wapas aane par dobara, app khuli rahe to
  // har 30 minute. Update ho jaye to banner bilkul hat jaye, purani cache
  // se bhi na aye; "Baad mein" sirf usi version ke liye.
  const updateCheckingRef = useRef(false);
  const applyUpdateInfo = (fresh: UpdateInfo) => {
    let dismissed: string | null = null;
    try { dismissed = localStorage.getItem('tdk-update-dismissed'); } catch { /* optional */ }
    setUpdateInfo(prev => {
      const merged = mergeUpdateCheck(prev, fresh, dismissed);
      setUpdateDismissed(!!merged.dismissedVersion && merged.info?.version === merged.dismissedVersion);
      try {
        if (merged.info) localStorage.setItem('tdk-update-info', JSON.stringify(merged.info));
        if (merged.dismissedVersion) localStorage.setItem('tdk-update-dismissed', merged.dismissedVersion);
        else localStorage.removeItem('tdk-update-dismissed');
        localStorage.setItem('tdk-last-update-check', String(Date.now()));
      } catch { /* storage optional */ }
      return merged.info;
    });
  };
  const runUpdateCheck = () => {
    if (updateCheckingRef.current) return; // double check ek saath nahi
    updateCheckingRef.current = true;
    const healthT0 = performance.now();
    checkForUpdate()
      .then(info => {
        if (info.status !== 'unknown') applyUpdateInfo(info);
        recordHealth({ kind: 'update-check', ok: info.status !== 'unknown',
          code: info.status, version: APP_VERSION, durationMs: performance.now() - healthT0 });
      })
      .catch(() => { /* offline/rate-limit: khamoshi, purana banner mehfooz */
        recordHealth({ kind: 'update-check', ok: false, code: 'check-failed', version: APP_VERSION });
      })
      .finally(() => { updateCheckingRef.current = false; });
  };
  useEffect(() => {
    try {
      const dismissed = localStorage.getItem('tdk-update-dismissed');
      const cachedRaw = localStorage.getItem('tdk-update-info');
      const cached = cachedRaw ? sanitizeCachedUpdate(JSON.parse(cachedRaw) as UpdateInfo) : null;
      // Update ho chuka hai to purana cached banner + dismiss foran saaf.
      const staleCache = !!cachedRaw && cached?.status !== (JSON.parse(cachedRaw) as UpdateInfo).status;
      if (staleCache) {
        localStorage.setItem('tdk-update-info', JSON.stringify(cached));
        localStorage.removeItem('tdk-update-dismissed');
        setUpdateDismissed(false);
      } else if (dismissed && cached?.version === dismissed) {
        setUpdateDismissed(true);
      }
    } catch { /* storage unavailable — update check is best-effort */ }
    runUpdateCheck(); // khulte hi har dafa, koi rok nahi
    const timer = window.setInterval(runUpdateCheck, UPDATE_CHECK_INTERVAL_MS);
    const onOnline = () => runUpdateCheck();
    const onVisible = () => { if (document.visibilityState === 'visible') runUpdateCheck(); };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const dismissUpdate = () => {
    setUpdateDismissed(true);
    try { if (updateInfo?.version) localStorage.setItem('tdk-update-dismissed', updateInfo.version); } catch { /* optional */ }
  };

  const markSynced = (uid: string, cloudUpdatedAt: string) => {
    const now = new Date().toISOString();
    saveSyncMeta(uid, { lastSyncedAt: cloudUpdatedAt, lastSyncAt: now });
    setGmailLastSync(now); setSyncPhase('synced');
  };
  const applyCloud = async (user: GmailUser, cloud: CloudDoc) => {
    const cloudState = parseCloudDoc(cloud);
    const cur = stateRef.current;
    if (!cloudState || !cur) { setSyncPhase('error'); return; }
    // Overwrite se pehle is device ka hisaab is Gmail ke naam mehfooz.
    if (hasRealData(cur)) await saveUidBackup(user.uid, cur);
    const merged = mergeRestoredSecrets(cur, cloudState);
    merged.pendingChanges = 0; merged.lastSyncAt = new Date().toISOString();
    setState(merged); saveState(merged);
    if (!merged.projects.some(p => p.id === siteId)) setSiteId(merged.projects[0]?.id ?? '');
    markSynced(user.uid, cloud.updatedAt);
  };
  const doPush = async (user: GmailUser, st: AppState): Promise<boolean> => {
    const built = buildCloudDoc(st, deviceLabel(), APP_VERSION);
    if ('error' in built) { setSyncPhase('error'); showToast(built.error); return false; }
    await pushCloudDoc(user.uid, built.doc);
    clearOutboxThrough(built.doc.updatedAt);
    markSynced(user.uid, built.doc.updatedAt);
    setState(prev => {
      if (!prev || prev.updatedAt !== st.updatedAt) return prev;
      const next = structuredClone(prev); next.pendingChanges = 0;
      next.lastSyncAt = new Date().toISOString(); saveState(next); return next;
    });
    return true;
  };
  const runGmailSync = async (user: GmailUser) => {
    if (needsEmailVerification(user)) { setSyncPhase('no-login'); return; } // tasdeeq se pehle sync nahi
    const cur = stateRef.current;
    if (!cur || syncingRef.current) return;
    if (cur.settings.killSync) return; // rok switch: sync band, hisaab is device par
    if (!navigator.onLine) { setSyncPhase('waiting-net'); return; }
    syncingRef.current = true; setSyncPhase('syncing');
    try {
      const cloud = await fetchCloudDoc(user.uid);
      const meta = loadSyncMeta(user.uid);
      const decision = decideSync({ local: cur, cloud, lastSyncedAt: meta?.lastSyncedAt ?? null });
      if (decision === 'pull' && cloud) await applyCloud(user, cloud);
      else if (decision === 'push') await doPush(user, cur);
      else if (decision === 'conflict' && cloud) {
        conflictRef.current = true; setGmailConflict(cloud); setSyncPhase('conflict');
      } else {
        if (cloud) markSynced(user.uid, cloud.updatedAt);
        else { setGmailLastSync(meta?.lastSyncAt ?? ''); setSyncPhase('synced'); }
      }
      recordHealth({ kind: 'sync', ok: true, code: decision, version: APP_VERSION });
    } catch {
      setSyncPhase(navigator.onLine ? 'error' : 'waiting-net');
      recordHealth({ kind: 'sync', ok: false, code: navigator.onLine ? 'sync-error' : 'offline', version: APP_VERSION });
    } finally { syncingRef.current = false; }
  };
  const resolveConflict = async (useCloud: boolean) => {
    const user = gmailRef.current; const cloud = gmailConflict; const cur = stateRef.current;
    if (!user || !cloud || !cur) return;
    setGmailBusy(true);
    try {
      if (useCloud) await applyCloud(user, cloud);
      else {
        const cloudState = parseCloudDoc(cloud);
        if (cloudState) await saveUidBackup(user.uid + '-cloud', cloudState);
        await doPush(user, cur);
      }
      conflictRef.current = false; setGmailConflict(null);
      showToast('✓ ' + t(cur.settings.lang).gmailSynced);
    } catch { setSyncPhase('error'); }
    setGmailBusy(false);
  };
  const gmailLogin = async () => {
    if (gmailBusy) return;
    setGmailBusy(true);
    try { await signInWithGmail(); }
    catch (e) { showToast(e instanceof Error ? e.message : 'Gmail login nahi hua'); }
    setGmailBusy(false);
  };
  const gmailLogout = async () => {
    try { await signOutGmail(); } catch { /* local hisaab mehfooz rehta hai */ }
  };
  // Auth state: login par sync, doosri Gmail par pehle wala hisaab backup.
  useEffect(() => {
    let unsub: (() => void) | undefined;
    watchGmailUser(u => {
      setAuthChecked(true);
      if (u) setLoginGateDone(true); // login yaad raha to seedha app (Vexora style)
      const prev = gmailRef.current;
      gmailRef.current = u; setGmailUser(u);
      if (!u) { setSyncPhase('no-login'); setGmailConflict(null); conflictRef.current = false; return; }
      const cur = stateRef.current;
      const begin = () => { void runGmailSync(u); };
      if (cur && hasRealData(cur) && prev?.uid !== u.uid) {
        // Pehle wale (ya baghair-login wale) hisaab ka snapshot mehfooz.
        void saveUidBackup(prev?.uid ?? 'pre-login', cur).then(begin);
      } else begin();
    }, msg => showToast(msg)).then(fn => { unsub = fn; }).catch(() => { /* Firebase na khule to app local chalti hai */ });
    return () => unsub?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Har change par debounced push; offline ho to intezar, online aate hi sync.
  useEffect(() => {
    if (!state || !gmailUser || conflictRef.current) return;
    const meta = loadSyncMeta(gmailUser.uid);
    if (!hasRealData(state)) return;
    if (meta && (state.updatedAt ?? '') <= meta.lastSyncedAt) return;
    if (!navigator.onLine) { setSyncPhase('waiting-net'); return; }
    window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(() => { void runGmailSync(gmailUser); }, 2500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.updatedAt, gmailUser?.uid]);
  // Realtime (v1.8.0): usi Gmail ki doosri device par attendance ya
  // kuch bhi add/change ho to yahan khud update — refresh nahi.
  // Apni hi push ki goonj ignore; dono taraf change ho to conflict
  // sheet (hisaab khamoshi se overwrite kabhi nahi).
  const pendingSeenRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!gmailUser || needsEmailVerification(gmailUser)) return;
    let unsub: (() => void) | undefined; let alive = true;
    watchCloudDoc(gmailUser.uid, cloud => {
      if (!alive || !cloud) return;
      const cur = stateRef.current; if (!cur || cur.settings.killSync) return;
      if (cloud.updatedAt === (cur.updatedAt ?? '')) return; // apni push
      const meta = loadSyncMeta(gmailUser.uid);
      if (meta && cloud.updatedAt <= meta.lastSyncedAt) return; // purana
      const localChanged = !!meta && (cur.updatedAt ?? '') > meta.lastSyncedAt;
      if (localChanged && hasRealData(cur)) {
        conflictRef.current = true; setGmailConflict(cloud); setSyncPhase('conflict');
        return;
      }
      // Nayi approval request aayi ho to owner ko notification
      const cloudState = parseCloudDoc(cloud);
      const fresh = (cloudState?.approvalRequests ?? []).filter(r => r.status === 'pending' && !pendingSeenRef.current.has(r.id));
      fresh.forEach(r => pendingSeenRef.current.add(r.id));
      void applyCloud(gmailUser, cloud).then(() => {
        if (fresh.length) {
          const L2 = t(cur.settings.lang);
          showToast('🔔 ' + L2.approvalNew + ' (' + fresh.length + ')');
          try {
            if ('Notification' in window && Notification.permission === 'granted') {
              new Notification(L2.app, { body: L2.approvalNew });
            }
          } catch { /* notification optional */ }
        }
      });
    }).then(fn => { unsub = fn; }).catch(() => { /* listener na lage to purana sync chalega */ });
    return () => { alive = false; unsub?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gmailUser?.uid]);
  useEffect(() => {
    const on = () => { const u = gmailRef.current; if (u) void runGmailSync(u); };
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { loadState().then(s => { const st = s ?? demoState(); setState(st); setSiteId(st.projects[0]?.id ?? ''); if (!s) saveState(st);
    recordHealth({ kind: 'app-open', ok: true, code: 'opened', version: APP_VERSION, durationMs: performance.now() });
  }).catch(() => { const st = demoState(); setState(st); setSiteId(st.projects[0]?.id ?? '');
    recordHealth({ kind: 'app-open', ok: false, code: 'load-failed', version: APP_VERSION, durationMs: performance.now() });
  }); }, []);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  useEffect(() => {
    if (!state) return;
    document.documentElement.dir = state.settings.lang === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.lang = state.settings.lang;
    document.documentElement.dataset.theme = state.settings.dark ? 'dark' : 'light';
    document.documentElement.classList.toggle('large-text', !!state.settings.largeText);
    document.documentElement.dataset.contrast = state.settings.highContrast ? 'high' : 'normal';
  }, [state?.settings.lang, state?.settings.dark, state?.settings.largeText, state?.settings.highContrast]);

  const showToast = (m: string, undo?: () => void) => {
    setToast(m); setUndoFn(undo ? () => undo : null);
    setTimeout(() => { setToast(''); setUndoFn(null); }, undo ? 8000 : 3200);
  };
  const success = (m?: string) => {
    setTick(true); setTimeout(() => setTick(false), 1100);
    try { navigator.vibrate?.(60); } catch { /* haptic optional */ }
    if (m) showToast(m);
  };
  /** Mutate a clone, append audit entry, persist to IndexedDB. Balances are never stored. */
  const lastSaveRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const update = (fn: (s: AppState) => void, action?: string, detail?: string, oldValue?: string, newValue?: string) => {
    // Double-tap Save guard: wohi action+detail 1.2s ke andar dobara aaye
    // to doosri dafa record nahi banta (cheezein double nahi hoti).
    const ADD_ACTIONS = ['add-owner','add-site','add-worker','add-worker-other-site','owner-payment','worker-payment','expense','variation','installment','mushtarka-add','naap','stock','quotation','attendance-batch'];
    if (action && ADD_ACTIONS.includes(action)) {
      const key = action + '|' + (detail ?? '');
      const now = Date.now();
      if (lastSaveRef.current.key === key && now - lastSaveRef.current.at < 1200) return;
      lastSaveRef.current = { key, at: now };
    }
    if (!can(role, kindForAction(action))) { showToast( t(state?.settings.lang ?? 'ur').noPermission); return; }
    setState(prev => {
      if (!prev) return prev;
      const s = structuredClone(prev); fn(s); if (!['ui-pref','role-switch','sync'].includes(action ?? '')) s.pendingChanges++; s.updatedAt = new Date().toISOString();
      if (action) s.audit.unshift(sealAuditEntry(
        { id: uid(), at: new Date().toISOString(), action, detail: detail ?? '', oldValue, newValue, actor: actorLabel(prev, role) },
        s.audit.find(a => a.hash)?.hash));
      // Offline outbox: change foran mehfooz queue mein (internet band
      // ho tab bhi), sync kamyab hone par queue saaf. State bhi foran
      // save — debounce par crash ho to aakhri change gum na ho.
      if (action && !['ui-pref','role-switch','sync'].includes(action)) {
        enqueueOutbox({ id: s.audit[0]?.id ?? uid(), at: s.updatedAt ?? new Date().toISOString(), action });
      }
      void saveState(s);
      return s;
    });
  };

  if (!state) return <div style={{ maxWidth: 720, margin: '40px auto', padding: 20 }}>
    <div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></div>;
  const L = t(state.settings.lang);
  const effectiveSiteId = resolveSiteId(state, siteId);
  const site = state.projects.find(p => p.id === effectiveSiteId);

  const anyPin = !!(state.settings.rolePins.owner || state.settings.rolePins.munshi || state.settings.rolePins.viewer || state.settings.pinHash);
  // Vexora-style login screen pehle (user order 2026-12-16): Continue
  // with Google, kisi bhi Gmail se; baghair login local rasta bhi hai,
  // maujooda data kabhi zaya nahi hota. Login yaad ho to seedha app.
  if (needsEmailVerification(gmailUser)) {
    return <VerifyEmailScreen L={L} email={gmailUser!.email} toast={toast}
      onVerified={() => { setGmailUser(u => u ? { ...u, emailVerified: true } : u); setLoginGateDone(true); showToast(L.verifyOk); }}
      onLogout={() => void gmailLogout()} />;
  }
  if (!loginGateDone && !gmailUser) {
    return <LoginScreen L={L} appOwner={appOwnerOf(state)} gmailBusy={gmailBusy}
      authChecked={authChecked} hasData={hasRealData(state)}
      onGmailLogin={() => void gmailLogin()} onSkip={() => setLoginGateDone(true)} toast={toast} />;
  }
  if (anyPin && !unlocked) {
    return <RolePinScreen L={L} appName={L.app} pins={state.settings.rolePins} legacyPin={state.settings.pinHash} appOwner={appOwnerOf(state)} gmailUser={gmailUser} gmailBusy={gmailBusy} onGmailLogin={() => void gmailLogin()} syncPhase={syncPhase}
      deviceUnlock={state.settings.deviceUnlock ?? null}
      onPinUpgraded={(r, h) => setState(prev => {
        if (!prev) return prev;
        const next = structuredClone(prev);
        next.settings.rolePins[r] = h;
        if (r === 'owner') next.settings.pinHash = h;
        saveState(next);
        return next;
      })}
      onUnlock={r => { setRole(r); setRoleChosen(true); setUnlocked(true); }} />;
  }
  void roleChosen;

  const tabs: { id: Tab; label: string; ico: string }[] = [
    { id: 'home', label: L.today, ico: 'home' }, { id: 'attendance', label: L.attendance, ico: 'check' },
    { id: 'money', label: L.money, ico: 'wallet' }, { id: 'people', label: L.people, ico: 'people' },
    { id: 'report', label: L.report, ico: 'chart' },
  ];
  const roleLabel = role === 'owner' ? L.ownerRole : role === 'munshi' ? L.munshi : L.viewer;
  const doRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const u = gmailRef.current;
      if (u && !needsEmailVerification(u)) await runGmailSync(u);
      runUpdateCheck();
      setLastRefresh(new Date().toISOString());
      showToast('✓ ' + L.refreshed);
    } finally { setRefreshing(false); }
  };
  const ctx = { state, update, L, site, siteId: effectiveSiteId, setSiteId, siteOpened, openSite: (id: string) => { setSiteId(id); setSiteOpened(true); setLedgerPerson(''); setTab('home'); }, goSites: () => { setSiteOpened(false); setLedgerPerson(''); setTab('sites'); }, peopleForm, setPeopleForm, setTab, showToast, success, setLedgerPerson, ledgerPerson, online, setUnlocked, role, setRole, updateInfo, setUpdateInfo, applyUpdateInfo, updateDismissed, dismissUpdate, gmailUser, syncPhase, gmailLastSync, gmailBusy, gmailLogin, gmailLogout, doRefresh, refreshing, lastRefresh, gmailSyncNow: () => { if (gmailUser) void runGmailSync(gmailUser); } };

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="side-brand"><Logo size={46} />
          <div><h2>{L.app}</h2><div className="small muted">{state.profile.businessName}</div>
            <div className="side-owner"><Icon name="crown" size={16} />{appOwnerOf(state).name}
              <span className="chip chip-amber">{L.ownerBadge}</span></div>
            <div className="small muted num" dir="ltr">{appOwnerOf(state).email}</div></div>
        </div>
        <button className={'side-btn' + (tab === 'sites' ? ' active' : '')} onClick={() => ctx.goSites()}>
          <Icon name="home" size={23} />{L.site}</button>
        {[...tabs, { id: 'send' as Tab, label: L.sendAll, ico: 'chat' }, { id: 'quotation' as Tab, label: L.quotation, ico: 'file' }, { id: 'settings' as Tab, label: L.settings, ico: 'settings' }].map(x => (
          <button key={x.id} className={'side-btn' + (tab === x.id ? ' active' : '')} onClick={() => (siteOpened || x.id === 'settings' ? setTab(x.id) : ctx.goSites())}>
            <Icon name={x.ico} size={23} />{x.label}</button>
        ))}
        <div className="side-foot">
          <span className="brand-sub"><span className={'status-dot' + (online ? '' : ' off')} />
            {online ? L.online : L.offline}<span className="brand-role"> · {roleLabel}</span></span>
          <div className="small muted num">Theke Daar Khata v{APP_VERSION}</div>
        </div>
      </aside>
      <main className="main"
        onTouchStart={e => { pullRef.current = window.scrollY <= 0 ? e.touches[0].clientY : null; }}
        onTouchEnd={e => {
          if (pullRef.current !== null && e.changedTouches[0].clientY - pullRef.current > 80) void ctx.doRefresh();
          pullRef.current = null;
        }}>
        <header className="appbar">
          <div className="brand"><Logo size={42} />
            <h1>{L.app}</h1>
            <span className={'status-dot' + (online ? '' : ' off')} title={(online ? L.online : L.offline) + ' · ' + roleLabel} aria-label={(online ? L.online : L.offline) + ' · ' + roleLabel} />
          </div>
          <button className="icon-btn lang-btn" aria-label="language" onClick={() => update(s => { s.settings.lang = s.settings.lang === 'ur' ? 'en' : 'ur'; }, 'ui-pref')}>{state.settings.lang === 'ur' ? 'English' : 'اردو'}</button>
          <button className="icon-btn" aria-label="dark" onClick={() => update(s => { s.settings.dark = !s.settings.dark; }, 'ui-pref')}>
            <Icon name={state.settings.dark ? 'sun' : 'moon'} size={22} /></button>
          <button className="icon-btn" aria-label="refresh" title={L.refreshNow} onClick={() => void ctx.doRefresh()}><span className={refreshing ? 'spin' : ''} style={{ display: 'inline-flex' }}><Icon name="refresh" size={22} /></span></button>
          <button className="icon-btn" aria-label="settings" onClick={() => setTab('settings')}><Icon name="settings" size={22} /></button>
        </header>
        {siteOpened && site && tab !== 'sites' && (
          <div className="open-site-bar">
            <button className="btn btn-sm" onClick={() => ctx.goSites()}>{L.backToSites}</button>
            <b className="grow">{site.name}</b>
            <span className="chip">{L.malikLabel}: {state.owners.find(o => o.id === site.ownerId)?.name ?? ''}</span>
            <span className="chip chip-green">{L.insideSiteOnly}</span>
          </div>
        )}
        {state.demo && (
          <div className="demo-strip">
            <span className="chip chip-amber">{L.demo}</span>
            <span className="grow">1 {L.owner} · 1 {L.site} · 1 {L.mistri} Rs 1,500 · 2 {L.mazdoor} Rs 1,000</span>
            <button className="demo-clear" disabled={role !== 'owner'} onClick={() => { if (confirm(L.clearDemo + '?')) { const e = emptyState(); e.settings = state.settings; e.appOwner = state.appOwner; setState(e); saveState(e); setSiteId(''); } }}>{L.clearDemo}</button>
          </div>
        )}
        <div className="page" key={tab}>
        {(tab === 'sites' || (!siteOpened && tab !== 'settings' && tab !== 'quotation')) && <SitesView {...ctx} />}
        {siteOpened && tab === 'home' && <Home {...ctx} />}
        {siteOpened && tab === 'attendance' && <AttendanceView {...ctx} />}
        {siteOpened && tab === 'money' && <Money {...ctx} />}
        {siteOpened && tab === 'people' && <People {...ctx} />}
        {siteOpened && tab === 'report' && <Report {...ctx} />}
        {siteOpened && tab === 'send' && <SendQueue {...ctx} />}
        {tab === 'settings' && <Settings {...ctx} />}
        {tab === 'quotation' && <QuotationView {...ctx} />}
        </div>
        <footer className="app-foot"><span className="num">Theke Daar Khata · {L.appVersion} v{APP_VERSION}</span></footer>
      </main>
      <button className="fab fab-desktop" aria-label="quick add" onClick={() => setTab('money')}><Icon name="plus" size={30} /></button>
      <nav className="bottomnav">
        {tabs.slice(0, 2).map(x => (
          <button key={x.id} className={tab === x.id ? 'active' : ''} onClick={() => (siteOpened ? setTab(x.id) : ctx.goSites())}>
            <Icon name={x.ico} size={24} /><span>{x.label}</span>
          </button>
        ))}
        <button className="nav-add" aria-label="quick add" onClick={() => (siteOpened ? setTab('money') : ctx.goSites())}><Icon name="plus" size={28} /></button>
        {tabs.slice(2).map(x => (
          <button key={x.id} className={tab === x.id ? 'active' : ''} onClick={() => (siteOpened ? setTab(x.id) : ctx.goSites())}>
            <Icon name={x.ico} size={24} /><span>{x.label}</span>
          </button>
        ))}
      </nav>
      {gmailConflict && (
        <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label={L.gmailConflictTitle}>
          <div className="sheet-card">
            <h3><Icon name="cloud" size={26} />{L.gmailConflictTitle}</h3>
            <p className="small">{L.gmailConflictHint}</p>
            <p className="small num">{L.gmailCloudAt}: {pkStamp(gmailConflict.updatedAt)} · {gmailConflict.device}<br />
              {L.gmailDeviceAt}: {state.updatedAt ? pkStamp(state.updatedAt) : '—'} · {deviceLabel()}</p>
            <div className="row wrap mt">
              <button className="btn btn-primary" disabled={gmailBusy} onClick={() => void resolveConflict(true)}>{L.gmailUseCloud}</button>
              <button className="btn btn-accent" disabled={gmailBusy} onClick={() => void resolveConflict(false)}>{L.gmailUseDevice}</button>
            </div>
          </div>
        </div>
      )}
      {tick && <div className="success-tick"><div><svg width="58" height="58" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m4.5 12.5 5 5 10-11" /></svg></div></div>}
      {toast && <div className="toast">{toast}{undoFn && <button className="undo-btn" onClick={() => { undoFn(); setToast(''); setUndoFn(null); }}>{L.undo}</button>}</div>}
    </div>
  );
}

type Ctx = {
  state: AppState; update: (fn: (s: AppState) => void, a?: string, d?: string, o?: string, n?: string) => void;
  L: ReturnType<typeof t>; site: AppState['projects'][0] | undefined; siteId: string;
  setSiteId: (v: string) => void; siteOpened: boolean; openSite: (id: string) => void; goSites: () => void; peopleForm: '' | 'owner' | 'site' | 'worker'; setPeopleForm: (v: '' | 'owner' | 'site' | 'worker') => void; setTab: (v: Tab) => void; showToast: (m: string, undo?: () => void) => void;
  setLedgerPerson: (v: string) => void; ledgerPerson: string; online: boolean; setUnlocked: (v: boolean) => void;
  success: (m?: string) => void; role: Role; setRole: (r: Role) => void;
  updateInfo: UpdateInfo | null; setUpdateInfo: (i: UpdateInfo | null) => void; applyUpdateInfo: (i: UpdateInfo) => void;
  updateDismissed: boolean; dismissUpdate: () => void;
  gmailUser: GmailUser | null; syncPhase: SyncPhase; gmailLastSync: string; gmailBusy: boolean;
  gmailLogin: () => void; gmailLogout: () => void; gmailSyncNow: () => void;
  doRefresh: () => Promise<void>; refreshing: boolean; lastRefresh: string;
};

/** Update button (v1.5.0, Play Protect fix).
 *  App ke paas install permission NAHI hai (usi se Play Protect
 *  "Harmful app blocked" kehta tha). Android par pehle Urdu 3-step
 *  guide sheet, phir official APK Chrome mein download — user Chrome
 *  se Open karke Install karta hai. Link official na ho to khulta hi nahi. */
function UpdateButton({ info, L, showToast, applyUpdateInfo }: { info: UpdateInfo; L: ReturnType<typeof t>; showToast: (m: string) => void; applyUpdateInfo: (i: UpdateInfo) => void }) {
  const [busy, setBusy] = useState(false);
  const [guide, setGuide] = useState(false);
  const [liveInfo, setLiveInfo] = useState(info);
  const isWeb = liveInfo.platform === 'web' || !liveInfo.url;

  const openDownload = (dl: UpdateInfo) => {
    if (!canOpenUpdateUrl(dl.url, dl.version, dl.platform)) {
      showToast(L.updateLinkBad); return;
    }
    window.open(dl.url, '_blank', 'noopener');
    showToast(dl.platform === 'windows' ? L.installStartingPc : L.installStarting);
  };
  // v1.6.2 PC bug fix: click par pehle FRESH check — cached purana
  // version (masalan chipka hua v1.2.0 banner) kabhi download nahi hoga,
  // hamesha sab se nayi release ka Setup/APK ayega. Fresh check fail ho
  // to purana download karne ke bajaye saaf paigham.
  const start = async (fromGuide = false) => {
    if (busy) return;
    if (liveInfo.platform === 'web') { setBusy(true); location.reload(); return; }
    setBusy(true);
    try {
      showToast(L.checkingUpdate);
      const fresh = await checkForUpdate(liveInfo.platform);
      const decision = resolveUpdateDownload(liveInfo, fresh);
      if (decision.action === 'check-failed') { showToast(L.updateCheckFailed); return; }
      applyUpdateInfo(fresh);
      setLiveInfo(decision.info);
      if (decision.action === 'already-latest') { showToast(`✓ ${L.upToDate} — v${APP_VERSION}`); return; }
      const dl = decision.info;
      if (!dl.url) { location.reload(); return; }
      const flow = chooseInstallFlow({ platform: dl.platform, hasUrl: !!dl.url });
      if (flow === 'browser-guide' && !fromGuide) { setGuide(true); return; }
      setGuide(false);
      openDownload(dl);
    } finally {
      setTimeout(() => setBusy(false), 1500);
    }
  };
  return (
    <>
      <button className="btn btn-accent" disabled={busy} onClick={() => void start()}>
        <Icon name="download" />{busy ? L.checkingUpdate : isWeb ? L.refreshNow : `${L.updateNow} — v${liveInfo.version}`}
      </button>
      {guide && (
        <div className="sheet-overlay" role="dialog" aria-modal="true" onClick={() => setGuide(false)}>
          <div className="sheet-card" dir={liveInfo.platform === 'windows' ? 'ltr' : undefined} onClick={e => e.stopPropagation()}>
            <h3><Icon name="download" />{liveInfo.platform === 'windows' ? L.pcGuideTitle : L.installGuideTitle}</h3>
            <p>{liveInfo.platform === 'windows' ? L.pcGuideBody : L.installGuideBody}</p>
            <p className="small muted">{liveInfo.platform === 'windows' ? L.pcGuideNote : L.playProtectNote}</p>
            <div className="row wrap mt">
              <button className="btn btn-accent" disabled={busy} onClick={() => void start(true)}>
                <Icon name="download" />{liveInfo.platform === 'windows' ? L.downloadPc : L.downloadInChrome} — v{liveInfo.version}</button>
              <button className="btn" onClick={() => setGuide(false)}>{L.close}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function UpdateBanner(c: Ctx) {
  const { L, updateInfo } = c;
  if (!updateInfo || updateInfo.status !== 'update') return null;
  return (
    <section className="update-banner" role="status">
      <div className="grow">
        <b><Icon name="bolt" /> {L.updateAvailable} — <span className="num">v{updateInfo.version}</span></b>
        <div className="small">{L.updateDataSafe}</div>
      </div>
      <div className="row wrap">
        <UpdateButton info={updateInfo} L={L} showToast={c.showToast} applyUpdateInfo={c.applyUpdateInfo} />
        <button className="btn btn-sm" onClick={c.dismissUpdate}>{L.later}</button>
      </div>
    </section>
  );
}

function PinScreen({ title, appName, onPin, wrong, L }: {
  title: string; appName: string; onPin: (p: string) => Promise<boolean>; wrong: string;
  L: ReturnType<typeof t>;
}) {
  const [pin, setPin] = useState(''); const [err, setErr] = useState('');
  const [lockMs, setLockMs] = useState(() => pinLockRemainingMs(loadPinLock()));
  useEffect(() => {
    if (lockMs <= 0) return;
    const id = setInterval(() => setLockMs(pinLockRemainingMs(loadPinLock())), 500);
    return () => clearInterval(id);
  }, [lockMs > 0]);
  const locked = lockMs > 0;
  const press = async (k: string) => {
    if (locked) return;
    if (k === '⌫') { setPin(pin.slice(0, -1)); return; }
    const next = (pin + k).slice(0, 4); setPin(next);
    if (next.length === 4) {
      if (!(await onPin(next))) {
        setErr(wrong); setPin('');
        setLockMs(pinLockRemainingMs(loadPinLock()));
      }
    }
  };
  return (
    <div className="card pin-wrap">
      <Logo size={76} /><h1 style={{ color: 'var(--primary)' }}>{appName}</h1>
      <p>{title}</p><div className="pin-dots">{'●'.repeat(pin.length)}{'○'.repeat(4 - pin.length)}</div>
      {err && !locked && <p className="neg" style={{ fontWeight: 700 }}>{err}</p>}
      {locked && <p className="neg" role="status" style={{ fontWeight: 700 }}>
        {L.pinLocked} — <span className="num">{Math.ceil(lockMs / 1000)}</span> {L.pinWaitSec}</p>}
      <div className="keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) => (
          <button key={i} disabled={!k || locked} onClick={() => press(k)}>{k}</button>
        ))}
      </div>
    </div>
  );
}

/** Email + password form (Login / Sign Up) — login screen aur Settings dono mein.
 * Sign Up par Gmail par tasdeeqi email jati hai; tasdeeq ke baad hi login/sync. */
function AuthForm({ L, showToast }: { L: ReturnType<typeof t>; showToast: (m: string) => void }) {
  const [tab, setTab] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const strength = passwordStrength(pw);
  const submit = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      if (tab === 'signup') await signUpWithEmail(name, email, pw);
      else await signInWithEmail(email, pw);
      // Auth state khud badlega: signup par tasdeeq screen, login par app.
    } catch (e) { setErr(e instanceof Error ? e.message : 'Login nahi hua'); }
    setBusy(false);
  };
  return (
    <div className="auth-form">
      <div className="auth-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'login'} className={'auth-tab' + (tab === 'login' ? ' active' : '')}
          onClick={() => { setTab('login'); setErr(''); }}>{L.authLoginTab}</button>
        <button role="tab" aria-selected={tab === 'signup'} className={'auth-tab' + (tab === 'signup' ? ' active' : '')}
          onClick={() => { setTab('signup'); setErr(''); }}>{L.authSignupTab}</button>
      </div>
      {tab === 'signup' && <p className="small muted">{L.authSignupHint}</p>}
      {tab === 'signup' && (<>
        <label className="f">{L.authName}</label>
        <input className="input" value={name} onChange={e => setName(e.target.value)}
          placeholder="Muhammad Aamir" autoComplete="name" />
      </>)}
      <label className="f">{L.authEmail}</label>
      <input className="input num" dir="ltr" type="email" value={email}
        onChange={e => setEmail(e.target.value)} placeholder="name@gmail.com" autoComplete="email" />
      <label className="f">{tab === 'signup' ? L.authCreatePassword : L.authPassword}</label>
      <div className="row" style={{ gap: 8 }}>
        <input className="input num grow" dir="ltr" type={showPw ? 'text' : 'password'} value={pw}
          onChange={e => setPw(e.target.value)}
          autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
          onKeyDown={e => { if (e.key === 'Enter') void submit(); }} />
        <button className="btn btn-sm" type="button" onClick={() => setShowPw(v => !v)}>
          {showPw ? L.authHidePw : L.authShowPw}</button>
      </div>
      {tab === 'signup' && pw.length > 0 && (
        <div className="pw-strength" aria-live="polite">
          <span className={'pw-bar s' + strength} />
          <span className="small">{strength === 0 ? L.authPwWeak : strength === 1 ? L.authPwWeak : strength === 2 ? L.authPwOk : L.authPwStrong}</span>
        </div>
      )}
      {err && <p className="neg auth-err" role="alert">{err}</p>}
      <button className="btn btn-primary auth-submit" disabled={busy} onClick={() => void submit()}>
        {busy ? L.gmailSyncing : tab === 'signup' ? L.authSignupBtn : L.authLoginBtn}</button>
      {tab === 'login' && (
        <button className="btn btn-sm auth-forgot" disabled={busy} onClick={async () => {
          setErr('');
          try { await sendPasswordReset(email); showToast(L.authResetSent); }
          catch (e) { setErr(e instanceof Error ? e.message : 'Link nahi gaya'); }
        }}>{L.authForgot}</button>
      )}
    </div>
  );
}

/** Tasdeeq screen: Gmail par gayi email se tasdeeq, dobara bhejna, check. */
function VerifyEmailScreen({ L, email, toast, onVerified, onLogout }: {
  L: ReturnType<typeof t>; email: string; toast: string;
  onVerified: () => void; onLogout: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  return (
    <div className="login-screen">
      <div className="login-card">
        <Logo size={84} />
        <h1>{L.verifyTitle}</h1>
        <p className="login-welcome num" dir="ltr">{email}</p>
        <p className="small muted">{L.verifyBody}</p>
        {msg && <p className="small" role="status" style={{ fontWeight: 700 }}>{msg}</p>}
        <button className="btn btn-primary login-skip" disabled={busy} onClick={async () => {
          setBusy(true); setMsg('');
          try {
            if (await refreshVerification()) onVerified();
            else setMsg(L.verifyNotYet);
          } catch (e) { setMsg(e instanceof Error ? e.message : L.verifyNotYet); }
          setBusy(false);
        }}>{busy ? L.loginChecking : L.verifyDoneBtn}</button>
        <button className="btn" disabled={busy} onClick={async () => {
          setBusy(true); setMsg('');
          try { await resendVerification(); setMsg(L.verifyResent); }
          catch (e) { setMsg(e instanceof Error ? e.message : 'Email nahi gayi'); }
          setBusy(false);
        }}>{L.verifyResend}</button>
        <button className="btn btn-sm" disabled={busy} onClick={onLogout}>{L.gmailLogout}</button>
        <p className="small muted num">Theke Daar Khata · {L.appVersion} v{APP_VERSION}</p>
      </div>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function LoginScreen({ L, appOwner, gmailBusy, authChecked, hasData, onGmailLogin, onSkip, toast }: {
  L: ReturnType<typeof t>; appOwner: { name: string; email: string };
  gmailBusy: boolean; authChecked: boolean; hasData: boolean;
  onGmailLogin: () => void; onSkip: () => void; toast: string;
}) {
  const [localToast, setLocalToast] = useState('');
  return (
    <div className="login-screen">
      <div className="login-card">
        <Logo size={84} />
        <h1>{L.app}</h1>
        <p className="login-welcome">{L.loginWelcome}</p>
        <div className="owner-login" role="status">
          <span className="owner-crown"><Icon name="crown" size={26} /></span>
          <div className="grow">
            <div className="owner-login-name">{appOwner.name} <span className="chip chip-amber">{L.ownerBadge}</span></div>
            <div className="small muted num" dir="ltr">{appOwner.email}</div>
          </div>
        </div>
        <AuthForm L={L} showToast={m => { setLocalToast(m); setTimeout(() => setLocalToast(''), 4000); }} />
        <p className="small muted auth-or">{L.authOrGoogle}</p>
        <button className="btn gmail-btn gmail-btn-big login-google" disabled={gmailBusy} onClick={onGmailLogin}>
          <GoogleG size={26} />{gmailBusy ? L.gmailSyncing : L.gmailLoginBtn}</button>
        <p className="small muted">{L.loginAnyGmail}</p>
        {needsHostingLink(location.hostname, location.protocol) && (
          <a className="btn btn-accent" href={ONLINE_APP_URL}>
            Naye online link par login karein — theke-daar-khata.web.app</a>
        )}
        {!authChecked && <p className="small muted">{L.loginChecking}</p>}
        <button className="btn btn-primary login-skip" onClick={onSkip}>{L.loginSkipLocal}</button>
        <p className="small muted">{L.loginDataSafe}{hasData ? ' ✓' : ''}</p>
        <p className="small muted num">Theke Daar Khata · {L.appVersion} v{APP_VERSION}</p>
      </div>
      {(toast || localToast) && <div className="toast">{toast || localToast}</div>}
    </div>
  );
}

function RolePinScreen({ L, appName, pins, legacyPin, appOwner, onUnlock, onPinUpgraded, gmailUser, gmailBusy, onGmailLogin, syncPhase, deviceUnlock }: {
  L: ReturnType<typeof t>; appName: string; pins: Record<Role, string>; legacyPin: string;
  appOwner: { name: string; email: string };
  gmailUser?: GmailUser | null; gmailBusy?: boolean; onGmailLogin?: () => void; syncPhase?: SyncPhase;
  deviceUnlock?: { credentialId: string; role: Role; createdAt: string } | null;
  onUnlock: (r: Role) => void;
  onPinUpgraded: (r: Role, newHash: string) => void;
}) {
  const [role, setRoleLocal] = useState<Role>('owner');
  const [duErr, setDuErr] = useState('');
  const labels: Record<Role, string> = { owner: L.ownerRole, munshi: L.munshi, viewer: L.viewer };
  const pinFor = (r: Role) => pins[r] || (r === 'owner' ? legacyPin : '');
  return (
    <div>
      <div className="owner-login" role="status">
        <span className="owner-crown"><Icon name="crown" size={26} /></span>
        <div className="grow">
          <div className="owner-login-name">{appOwner.name} <span className="chip chip-amber">{L.ownerBadge}</span></div>
          <div className="small muted num" dir="ltr">{appOwner.email}</div>
        </div>
      </div>
      <div className="row wrap" style={{ justifyContent: 'center', marginTop: 14 }}>
        {gmailUser
          ? <span className="chip chip-green"><GoogleG /> {gmailUser.email} · {syncPhase === 'synced' ? L.gmailSynced : L.gmailSyncing}</span>
          : <button className="btn gmail-btn" disabled={gmailBusy} onClick={onGmailLogin}><GoogleG />{L.gmailLoginBtn}</button>}
      </div>
      <div className="row wrap" style={{ justifyContent: 'center', marginTop: 24 }}>
        {(['owner', 'munshi', 'viewer'] as Role[]).map(r => (
          <button key={r} className={'btn btn-sm' + (role === r ? ' btn-primary' : '')} onClick={() => setRoleLocal(r)}>{labels[r]}</button>
        ))}
      </div>
      {deviceUnlock && (
        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <button className="btn btn-accent" onClick={async () => {
            setDuErr('');
            if (await verifyDeviceUnlock(deviceUnlock)) { clearPinLock(); onUnlock(deviceUnlock.role); }
            else setDuErr(L.deviceUnlockFail);
          }}><Icon name="lock" />{L.deviceUnlock}</button>
          {duErr && <p className="neg" role="alert" style={{ fontWeight: 700 }}>{duErr}</p>}
        </div>
      )}
      {pinFor(role)
        ? <PinScreen key={role} title={labels[role] + ' — ' + L.pinEnter} appName={appName} wrong={L.wrongPin} L={L}
            onPin={async pin => {
              if (pinLockRemainingMs(loadPinLock()) > 0) return false;
              const v = await verifyPin(pin, pinFor(role));
              if (!v.ok) { savePinLock(registerPinFailure(loadPinLock())); return false; }
              clearPinLock();
              // Purana hash tha to mazboot PBKDF2 hash se badal do (migration).
              if (v.needsUpgrade) onPinUpgraded(role, await hashPinSecure(pin));
              onUnlock(role); return true;
            }} />
        : <div className="card pin-wrap">
            <Logo size={76} /><h1 style={{ color: 'var(--primary)' }}>{appName}</h1>
            <p>{labels[role]}</p>
            <button className="btn btn-primary" onClick={() => onUnlock(role)}>✓ {L.today}</button>
          </div>}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="card empty-state">
    <svg width="92" height="72" viewBox="0 0 92 72" fill="none" aria-hidden="true">
      <rect x="14" y="8" width="64" height="56" rx="10" fill="var(--primary-soft)" />
      <path d="M46 14v44" stroke="var(--primary)" strokeWidth="2.5" />
      <path d="M24 24h14M24 34h14M24 44h9M54 24h14M54 34h14M54 44h9" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" opacity=".55" />
      <circle cx="70" cy="56" r="11" fill="var(--accent)" />
      <path d="M66 56h8M70 52v8" stroke="#7C4A03" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
    <p>{text}</p></div>;
}

/** Baqaya lena display: contract raqam hi na likhi ho (0) to negative
 *  "-30,000" ajeeb lagta hai — saaf likho ke contract set nahi, mila
 *  hua alag hai. Hisaab (remaining) andar waisa hi rehta hai. */
function remainingText(L: Ctx['L'], tot: { contractTotal: number; received: number; remaining: number }) {
  return tot.contractTotal > 0 ? fmtRs(tot.remaining) : `${L.contractNotSet} · ${L.received}: ${fmtRs(tot.received)}`;
}

/** Munshi ki tabdeeli approval ke liye bhejo — asal haazri tab lagegi
 *  jab owner Accept kare. Request sync se owner ke mobile par jayegi. */
function sendApproval(c: Ctx, items: Parameters<typeof addApprovalRequest>[1]) {
  c.update(s2 => { addApprovalRequest(s2, items, actorLabel(s2, c.role) + ' · ' + deviceLabel()); },
    'approval-request', items.map(it => `${it.workerName} ${it.date}`).join(', '));
  c.showToast('🔔 ' + c.L.approvalSent);
}

/** Owner approval (v1.8.0): munshi ki guzri-tareekh / lagi-haazri
 *  tabdeeli yahan pending dikhti hai — kis ne, kis site/bande/tareekh,
 *  purana → naya. Owner Accept kare to lage, Reject to na lage.
 *  Request Gmail sync se owner ke mobile par khud aati hai. */
function ApprovalsCard(c: Ctx) {
  const { state, L, update } = c;
  const pending = pendingApprovals(state);
  if (!pending.length) return null;
  const statusLabel = (st?: string) => st ? (L[st as keyof typeof L] as string ?? st) : '—';
  return (
    <section className="card mb" style={{ borderColor: 'var(--danger)' }}>
      <h3><Icon name="bell" />{L.approvalTitle} <span className="chip chip-red">{pending.length}</span></h3>
      {'Notification' in window && Notification.permission === 'default' && (
        <button className="btn btn-sm mb" onClick={() => { void Notification.requestPermission(); }}><Icon name="bell" size={18} />{L.notifications}</button>)}
      {pending.map(req => (
        <div key={req.id} className="mb">
          <p className="small muted">{L.approvalBy}: <b>{req.requestedBy}</b> · <span className="num">{pkStamp(req.requestedAt)}</span></p>
          {req.items.map((it, i) => (
            <p key={i} className="small">
              <b>{it.workerName}</b> · {state.projects.find(p => p.id === it.projectId)?.name ?? ''} · <span className="num">{it.date} · {weekdayName(it.date, state.settings.lang)}</span>
              {' '}· {L.approvalOldNew}: <b>{statusLabel(it.oldStatus)}{it.oldAmount !== undefined ? ` (${fmtRs(it.oldAmount)})` : ''} → {it.voidIt ? L.voidIt : statusLabel(it.newStatus)}</b>
              {it.substituteName ? ` · ${L.badli}: ${it.substituteName}` : ''}{it.absentReason ? ` · ${L.wajah}: ${it.absentReason}` : ''}
            </p>
          ))}
          {c.role === 'owner' ? (
            <div className="row wrap mt">
              <button className="btn btn-primary" onClick={() => {
                let n = 0; update(s2 => { n = decideApproval(s2, req.id, true, actorLabel(s2, c.role)); }, 'approval-accept', req.items.map(it => `${it.workerName} ${it.date}`).join(', '));
                c.success('✓ ' + L.approvalAccept + ' (' + n + ')');
              }}>{L.approvalAccept}</button>
              <button className="btn" onClick={() => {
                update(s2 => { decideApproval(s2, req.id, false, actorLabel(s2, c.role)); }, 'approval-reject', req.items.map(it => `${it.workerName} ${it.date}`).join(', '));
                c.showToast('✓ ' + L.approvalReject);
              }}>{L.approvalReject}</button>
            </div>
          ) : <p className="small"><span className="chip chip-amber">{L.approvalSent}</span></p>}
        </div>
      ))}
    </section>
  );
}

/** SITE-FIRST (user order v1.7.9): pehle sites ki list, jis par click
 *  karein woh khule. Card par malik alag label ke saath (worker count
 *  mein kabhi nahi), worker count sirf asal worker. */
function SitesView(c: Ctx) {
  const { state, L } = c;
  return (
    <div>
      {shouldShowUpdateBanner(c.updateInfo, c.updateDismissed ? c.updateInfo?.version : null) && <UpdateBanner {...c} />}
      <h2 className="section-title"><Icon name="home" size={26} />{L.sitesList}</h2>
      <div className="row wrap mb"><button className="btn btn-sm" disabled={c.refreshing} onClick={() => void c.doRefresh()}><Icon name="refresh" size={18} />{L.refreshNow}</button>{c.lastRefresh && <span className="small muted num">{L.lastRefresh}: {pkStamp(c.lastRefresh)}</span>}<span className="small muted">{L.pullRefresh}</span></div>
      <ApprovalsCard {...c} />
      {state.projects.filter(pr => !pr.archived).map(pr => { const ss = siteSummary(state, pr); const tot = projectTotals(state, pr); return (
        <button key={pr.id} type="button" className="site-card site-open-card" onClick={() => c.openSite(pr.id)}>
          <span className="row wrap"><b className="grow site-open-name">{pr.name}</b>
            <span className="chip">{L.malikLabel}: {ss.owner?.name ?? ''}</span>
            <span className="chip chip-blue">{ss.memberCount} {L.worker}</span>
            <span className="chip">{pr.contractType === 'daily' ? `${L.contractDailyType} ${fmtRs(pr.ownerDailyRate ?? 0)}` : tot.contractTotal > 0 ? `${L.contractTotalType} ${fmtRs(pr.contractAmount)}` : L.contractNotSet}</span></span>
          <span className="small num site-card-nums">{L.received}: <b className="pos">{fmtRs(ss.received)}</b> · {L.baqayaLena}: <b className="neg">{remainingText(L, tot)}</b> · {L.kulDiyaGaya}: <b>{fmtRs(ss.paidToMembers)}</b> · {L.baqaya}: <b>{fmtRs(ss.baqayaMembers)}</b> · {L.mushtarkaTotal}: <b>{fmtRs(sharedExpenseTotal(state, pr.id))}</b></span>
          <span className="chip chip-green site-open-btn">{L.openSite} →</span>
        </button>); })}
      {!state.projects.some(pr => !pr.archived) && <div className="card muted mb">{L.addSiteFirst}</div>}
      <button className="btn btn-accent mt" disabled={c.role === 'viewer'}
        onClick={() => { c.setPeopleForm('site'); if (c.site) c.openSite(c.site.id); c.setTab('people'); }}>+ {L.addSite}</button>
    </div>
  );
}


/** Malik se mile paisay — v1.7.7 (user: option nazar nahi aa raha tha).
 *  Dashboard makan card + Paisa screen dono par bara saaf button, form
 *  (raqam/tareekh/tareeqa/note), mila/baqaya foran, history void+restore.
 *  Dono contract qismon mein projectTotals se hisaab banta hai. */
function MalikPaisayPanel({ c, project, defaultOpen = false }: { c: Ctx; project: AppState['projects'][0]; defaultOpen?: boolean }) {
  const { state, L, update } = c;
  const [open, setOpen] = useState(defaultOpen);
  const [amt, setAmt] = useState(''); const [method, setMethod] = useState('Cash');
  const [date, setDate] = useState(today()); const [note, setNote] = useState('');
  const photoRef = useRef<string>('');
  const owner = state.owners.find(o => o.id === project.ownerId);
  const tot = projectTotals(state, project);
  const rows = state.ownerPayments.filter(x => x.projectId === project.id && !x.voided)
    .slice().sort((a, b) => b.date.localeCompare(a.date));
  const save = () => {
    if (!num(amt)) { c.showToast(L.amountRequired); return; }
    const amount = num(amt);
    update(st => st.ownerPayments.unshift({ id: uid(), projectId: project.id, ownerId: project.ownerId, date, amount, method, note, voided: false, photo: photoRef.current || undefined }),
      'owner-payment', `${owner?.name ?? project.name} — ${fmtRs(amount)} (${method})`);
    photoRef.current = ''; setAmt(''); setNote('');
    c.success('✓ ' + L.malikPaisaySaved + ' — ' + fmtRs(amount));
  };
  const setVoid = (id: string, v: boolean, label: string) => {
    update(st => { st.ownerPayments.find(x => x.id === id)!.voided = v; }, v ? 'void' : 'void-undo', label);
    c.showToast('✓ ' + (v ? L.void : L.restoreItem),
      () => update(st => { st.ownerPayments.find(x => x.id === id)!.voided = !v; }, v ? 'void-undo' : 'void', label));
  };
  return (
    <div className="malik-paisay">
      <button type="button" className="btn btn-primary malik-paisay-btn" disabled={c.role === 'viewer'}
        onClick={() => { c.setSiteId(project.id); setOpen(!open); }}>
        <Icon name="arrowDown" size={24} />{L.gotMoney}{owner ? ` — ${owner.name}` : ''}
      </button>
      {open && (
        <div className="malik-paisay-form">
          <p className="small muted">{L.malikPaisayHint} · {project.name}</p>
          <div className="pay-grid">
            <div className="pay-box pay-box-paid"><div className="pay-label">{L.received}</div><div className="pay-amt num">{fmtRs(tot.received)}</div></div>
            <div className="pay-box pay-box-baqaya"><div className="pay-label">{L.baqayaLena}</div><div className="pay-amt num">{remainingText(L, tot)}</div></div>
          </div>
          <div className="grid2">
            <div><label className="f">{L.amount} (Rs)</label><input className="input num" inputMode="numeric" value={amt} onChange={e => setAmt(e.target.value)} placeholder="50000" /></div>
            <div><label className="f">{L.method}</label><select className="input" value={method} onChange={e => setMethod(e.target.value)}>
              {['Cash', 'Bank', 'Easypaisa', 'JazzCash'].map(m => <option key={m}>{m}</option>)}</select></div>
            <div><label className="f">{L.date}</label><input className="input num" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
            <div><label className="f">{L.note}</label><input className="input" value={note} onChange={e => setNote(e.target.value)} /></div>
            <div><label className="f">{L.photo}</label><input className="input" type="file" accept="image/*" onChange={e => {
              const f = e.target.files?.[0]; if (!f) return; const r = new FileReader();
              r.onload = () => { photoRef.current = String(r.result); c.showToast('✓'); }; r.readAsDataURL(f);
            }} /></div>
          </div>
          {!num(amt) && <p className="small muted mt">{L.amountRequired}</p>}
          <button type="button" className="btn btn-primary mt malik-paisay-save" disabled={c.role === 'viewer'} onClick={save}>✓ {L.save} — {L.gotMoney}</button>
          <h4 className="sab-group">{L.malikPaisayHistory} ({rows.length})</h4>
          {rows.map(r => (
            <div key={r.id} className={'row wrap ' + (r.voided ? 'voided' : '')}>
              <span className="grow"><span className="num">{r.date} · {weekdayName(r.date, state.settings.lang)}</span> · {r.method}{r.note ? ' · ' + r.note : ''}</span>
              <b className="num pos">{fmtRs(r.amount)}</b>
              {r.voided
                ? <><span className="chip chip-red">{L.void}</span>
                    <button type="button" className="btn btn-sm" disabled={c.role !== 'owner'}
                      onClick={() => setVoid(r.id, false, `${owner?.name ?? ''} ${fmtRs(r.amount)}`)}>{L.restoreItem}</button></>
                : <button type="button" className="btn btn-sm" disabled={c.role !== 'owner'}
                    onClick={() => setVoid(r.id, true, `${owner?.name ?? ''} ${fmtRs(r.amount)}`)}>{L.voidIt}</button>}
            </div>
          ))}
          {!rows.length && <p className="muted small">{L.empty}</p>}
        </div>
      )}
    </div>
  );
}

/** Mushtarka Kharcha (v1.7.8): mushtarka cheez ke paisay ALAG likhe jate
 *  hain — na member ke khate/baqaya mein, na malik ke mila/baqaya mein.
 *  Har site ka alag total + tareekh-war list, kaam khatam par hisaab. */
function MushtarkaPanel({ c, project }: { c: Ctx; project: AppState['projects'][0] }) {
  const { state, L, update } = c;
  const [open, setOpen] = useState(false);
  const [item, setItem] = useState(''); const [amt, setAmt] = useState('');
  const [date, setDate] = useState(today()); const [note, setNote] = useState('');
  const [editId, setEditId] = useState('');
  const photoRef = useRef<string>('');
  const rows = sharedExpensesOf(state, project.id).filter(x => !x.voided);
  const total = sharedExpenseTotal(state, project.id);
  const save = () => {
    if (!item.trim() || !num(amt)) { c.showToast(L.amountRequired); return; }
    const amount = num(amt);
    if (editId) {
      update(st => { const r = (st.sharedExpenses ?? []).find(x => x.id === editId);
        if (r) { r.item = item.trim(); r.amount = amount; r.date = date; r.note = note; if (photoRef.current) r.photo = photoRef.current; } },
        'mushtarka-edit', `${item.trim()} — ${fmtRs(amount)}`);
    } else {
      update(st => { (st.sharedExpenses ??= []).unshift({ id: uid(), projectId: project.id, date, item: item.trim(), amount, note, photo: photoRef.current || undefined, voided: false }); },
        'mushtarka-add', `${project.name} — ${item.trim()} — ${fmtRs(amount)}`);
    }
    photoRef.current = ''; setItem(''); setAmt(''); setNote(''); setEditId('');
    c.showToast('✓ ' + L.mushtarkaSaved);
  };
  const setVoid = (id: string, v: boolean, label: string) => {
    update(st => { const r = (st.sharedExpenses ?? []).find(x => x.id === id); if (r) r.voided = v; },
      v ? 'mushtarka-void' : 'mushtarka-restore', label);
    if (v) c.showToast('✓ ' + L.void, () => setVoid(id, false, label));
  };
  return (
    <div>
      <button type="button" className="btn btn-accent malik-paisay-btn" disabled={c.role === 'viewer'}
        onClick={() => { c.setSiteId(project.id); setOpen(!open); }}>
        <Icon name="box" size={24} />{L.mushtarka} — {project.name} · {fmtRs(total)}</button>
      {open && <div className="mt">
        <p className="small muted">{L.mushtarkaHint}</p>
        <div className="grid2">
          <div><label className="f">{L.mushtarkaItem}</label>
            <input className="input" value={item} onChange={e => setItem(e.target.value)} /></div>
          <div><label className="f">{L.amount}</label>
            <input className="input num" inputMode="numeric" value={amt} onChange={e => setAmt(e.target.value)} /></div>
          <div><label className="f">{L.date}</label>
            <input className="input num" type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} /></div>
          <div><label className="f">{L.note}</label>
            <input className="input" value={note} onChange={e => setNote(e.target.value)} /></div>
        </div>
        <label className="f">{L.photo}</label>
        <input className="input" type="file" accept="image/*" onChange={e => {
          const f = e.target.files?.[0]; if (!f) return;
          const r = new FileReader(); r.onload = () => { photoRef.current = String(r.result); c.showToast('✓'); }; r.readAsDataURL(f);
        }} />
        {(!item.trim() || !num(amt)) && <p className="small muted mt">{L.amountRequired}</p>}
        <button type="button" className="btn btn-primary mt" disabled={c.role === 'viewer' || !item.trim() || !num(amt)} onClick={save}>
          ✓ {editId ? L.editItem : L.save} — {L.mushtarka}</button>
        {editId && <button type="button" className="btn mt" onClick={() => { setEditId(''); setItem(''); setAmt(''); setNote(''); }}>{L.cancel}</button>}
        <h4 className="sab-group">{L.mushtarka} ({rows.length}) · {L.mushtarkaTotal}: <span className="num">{fmtRs(total)}</span></h4>
        {rows.map(r => (
          <div key={r.id} className={'row wrap ' + (r.voided ? 'voided' : '')}>
            <span className="grow"><span className="num">{r.date} · {weekdayName(r.date, state.settings.lang)}</span> · <b>{r.item}</b>{r.note ? ' · ' + r.note : ''}</span>
            <b className="num">{fmtRs(r.amount)}</b>
            {r.voided
              ? <><span className="chip chip-red">{L.void}</span>
                  <button type="button" className="btn btn-sm" disabled={c.role !== 'owner'}
                    onClick={() => setVoid(r.id, false, `${r.item} ${fmtRs(r.amount)}`)}>{L.restoreItem}</button></>
              : <><button type="button" className="btn btn-sm" disabled={c.role === 'viewer'}
                    onClick={() => { setEditId(r.id); setItem(r.item); setAmt(String(r.amount)); setDate(r.date); setNote(r.note ?? ''); }}>{L.editItem}</button>
                  <button type="button" className="btn btn-sm" disabled={c.role !== 'owner'}
                    onClick={() => setVoid(r.id, true, `${r.item} ${fmtRs(r.amount)}`)}>{L.voidIt}</button></>}
          </div>
        ))}
        {!rows.length && <p className="muted small">{L.empty}</p>}
      </div>}
    </div>
  );
}

let reminderNotified = false;
/** Mazdoor + Mistri kul: kul dihaadiyan, dihaadiyon ki kul raqam, kul diya gaya, baqaya.
 *  Mistri / mazdoor alag line bhi. Removed bande aur voided record shamil nahi. */
function LaborTotalsCard(c: Ctx) {
  const { state, L } = c;
  const t = laborTotals(state, c.site?.id ?? '__no-site__');
  const line = (label: string, x: typeof t.all) => (
    <div className="small mt"><b>{label}:</b> {L.kulDihaadiyan} <b className="num">{fmtDihaadi(x.dihaadi)}</b>
      {x.otHours > 0 && <> (+{x.otHours} {L.otHours})</>} · {L.kulRaqam} <b className="num">{fmtRs(x.earned)}</b>
      {' '}· {L.kulDiyaGaya} <b className="num pos">{fmtRs(x.paid)}</b> · {L.baqaya} <b className={'num ' + (x.baqaya < 0 ? 'neg' : '')}>{fmtRs(x.baqaya)}</b></div>
  );
  return (
    <div className="card mb"><h3><Icon name="people" />{L.mazdoorMistriKul}{c.site ? ` — ${c.site.name}` : ''} ({t.all.count})</h3>
      <div className="stat-grid">
        <div><div className="muted small">{L.siteWorkingDays}</div><b className="num big-num">{fmtDihaadi(t.workingDays)}</b>
          <div className="small muted">{L.membersDihaadiSum}: <b className="num">{fmtDihaadi(t.all.dihaadi)}</b></div>
          {t.all.otHours > 0 && <div className="small muted num">+{t.all.otHours} {L.otHours}</div>}</div>
        <div><div className="muted small">{L.kulRaqam}</div><b className="num">{fmtRs(t.all.earned)}</b></div>
        <div><div className="muted small">{L.kulDiyaGaya}</div><b className="num pos">{fmtRs(t.all.paid)}</b></div>
        <div><div className="muted small">{L.baqayaDena}</div><b className={'num ' + (t.all.baqaya < 0 ? 'neg' : '')}>{fmtRs(t.all.baqaya)}</b></div>
      </div>
      {line(L.mistri, t.mistri)}
      {line(L.mazdoorHelper, t.mazdoor)}
      {c.site && siteWorkers(state, c.site.id).filter(w => w.kind === 'daily' && w.type !== 'supplier').map(w => {
        const led = workerLedger(state, w.id, c.site!.id);
        return <div key={w.id} className="small mt muted">{w.name} ({L[w.type]}): {L.kulDihaadiyan} <b className="num">{fmtDihaadi(led.dihaadi)}</b> · {fmtRs(led.earned)}</div>;
      })}
    </div>
  );
}

function Home(c: Ctx) {
  const { state, L } = c; const td = today(); const site = c.site;
  const [showSabHaazri, setShowSabHaazri] = useState(false);
  useEffect(() => {
    if (reminderNotified) return;
    const r = dueReminders(state, td);
    if (r.installments.length && 'Notification' in window && Notification.permission === 'granted') {
      reminderNotified = true;
      try { new Notification(L.app, { body: r.installments.map(i => `${i.label}: ${fmtRs(i.amount)} (${i.dueDate})`).join('\n') }); } catch { /* optional */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const siteWorkerIds = new Set(site ? siteWorkers(state, site.id).map(w => w.id) : []);
  const attRowsToday = state.attendance.filter(a => a.date === td && !a.voided && !!site && a.projectId === site.id && siteWorkerIds.has(a.workerId));
  const attToday = attRowsToday.filter(a => a.status !== 'absent').length;
  const fullToday = attRowsToday.filter(a => ['full', 'double', 'overtime'].includes(a.status)).length;
  const halfToday = attRowsToday.filter(a => ['half', 'fraction'].includes(a.status)).length;
  const absentToday = attRowsToday.filter(a => ['absent', 'leave', 'holiday', 'weeklyoff'].includes(a.status)).length;
  const dihaadiToday = sum(attRowsToday.map(a => a.amount));
  const cashIn = sum(state.ownerPayments.filter(p => p.date === td && !p.voided && (!site || p.projectId === site.id)).map(p => p.amount));
  const cashOut = sum(state.workerPayments.filter(p => p.date === td && !p.voided && (!site || p.projectId === site.id)).map(p => p.amount))
    + sum(state.expenses.filter(e => e.date === td && !e.voided && (!site || e.projectId === site.id)).map(e => e.amount));
  const toReceive = site ? Math.max(0, projectTotals(state, site).remaining)
    : sum(state.projects.map(p => Math.max(0, projectTotals(state, p).remaining)));
  const toPay = sum((site ? siteWorkers(state, site.id) : []).map(w => Math.max(0, workerLedger(state, w.id, site?.id).balance)));
  const overdue = state.installments.filter(i => !i.paid && i.dueDate < td && (!site || i.projectId === site.id));
  const reminders = dueReminders(state, td);
  const upcoming = state.installments.filter(i => !i.paid && i.dueDate >= td && (!site || i.projectId === site.id)).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return (
    <div>
      {shouldShowUpdateBanner(c.updateInfo, c.updateDismissed ? c.updateInfo?.version : null) && <UpdateBanner {...c} />}
      <div className="greeting-block">
        <h2 className="greeting">{L.greeting}</h2>
        <div className="greeting-name">{state.profile.businessName || appOwnerOf(state).name}
          {' '}<span className="chip chip-amber owner-badge"><Icon name="crown" size={15} />{appOwnerOf(state).name} · {L.ownerBadge}</span>
          {' '}<button className="chip gmail-chip" onClick={() => c.setTab('settings')}><GoogleG />{c.gmailUser
            ? `${c.gmailUser.email} · ${c.syncPhase === 'synced' ? L.gmailSynced : c.syncPhase === 'waiting-net' ? L.gmailWaitingNet : c.syncPhase === 'conflict' ? L.gmailConflictTitle : L.gmailSyncing}`
            : L.gmailLoginBtn}</button></div>
      </div>
      <div className="today-head">
        <div className="today-day">{weekdayName(td, state.settings.lang)}</div>
        <div className="today-date num">{new Date().toLocaleDateString(state.settings.lang === 'ur' ? 'ur-PK' : 'en-GB', { timeZone: PK_TZ, day: 'numeric', month: 'long', year: 'numeric' })}</div>
        <span className="chip chip-green">{L.pkDate}</span>
      </div>
      <section className="hero">
        <div className="hero-label"><Icon name="hand" size={19} />{L.toReceive}</div>
        <div className="hero-amount">{fmtRs(toReceive)}</div>
        <div className="hero-sub"><span>{L.toPay}</span><b className="num">{fmtRs(toPay)}</b></div>
        <div className="hero-grid">
          <div className="hero-stat"><div className="hs-label"><Icon name="check" size={16} />{L.todayAtt}</div>
            <div className="hs-value">{attToday}</div></div>
          <div className="hero-stat"><div className="hs-label"><Icon name="arrowDown" size={16} />{L.cashIn}</div>
            <div className="hs-value">{fmtRs(cashIn)}</div></div>
          <div className="hero-stat"><div className="hs-label"><Icon name="arrowUp" size={16} />{L.cashOut}</div>
            <div className="hs-value amber">{fmtRs(cashOut)}</div></div>
        </div>
      </section>
      <section className="today-strip" aria-label={L.todayAtt}>
        <div className="ts-cell ts-full"><span className="ts-num num">{fullToday}</span><span className="ts-label">{L.full}</span></div>
        <div className="ts-cell ts-half"><span className="ts-num num">{halfToday}</span><span className="ts-label">{L.half}</span></div>
        <div className="ts-cell ts-absent"><span className="ts-num num">{absentToday}</span><span className="ts-label">{L.absent}</span></div>
        <div className="ts-cell ts-amt"><span className="ts-num num">{fmtRs(dihaadiToday)}</span><span className="ts-label">{L.aajDihaadi}</span></div>
      </section>
      <div className="quick-grid">
        <button className="quick-tile" onClick={() => c.setTab('attendance')}>
          <span className="well well-teal"><Icon name="check" size={26} /></span><span className="quick-label">{L.quickAtt}</span></button>
        <button className="quick-tile" onClick={() => c.setTab('money')}>
          <span className="well well-green"><Icon name="arrowDown" size={26} /></span><span className="quick-label">{L.gotMoney}</span></button>
        <button className="quick-tile" onClick={() => c.setTab('money')}>
          <span className="well well-amber"><Icon name="arrowUp" size={26} /></span><span className="quick-label">{L.gaveMoney}</span></button>
        <button className="quick-tile" onClick={() => c.setTab('send')}>
          <span className="well well-blue"><Icon name="chat" size={26} /></span><span className="quick-label">{L.sendAll}</span></button>
      </div>
      <button className="btn btn-accent sab-haazri-btn" disabled={c.role === 'viewer'} onClick={() => setShowSabHaazri(!showSabHaazri)}>
        <Icon name="check" size={26} />{L.sabHaazri}</button>
      {showSabHaazri && <SabHaazriPanel key={c.siteId} c={c} onDone={() => setShowSabHaazri(false)} />}
      <ApprovalsCard {...c} />
      <LaborTotalsCard {...c} />
      {site && (() => { const abs = state.attendance.filter(a => a.projectId === site.id && !a.voided && a.date === td && isGairHaazirStatus(a.status) && siteWorkers(state, site.id).some(w => w.id === a.workerId)).sort((a, b) => a.date.localeCompare(b.date));
        return <div className="card mb"><h3>✕ {L.gairHaazirList} — {td} <span className="chip chip-red">{abs.length}</span></h3>
          {abs.map(a => <p key={a.id} className="small"><span className="num">{a.date} · {weekdayName(a.date, state.settings.lang)}</span> · <b>{state.workers.find(w => w.id === a.workerId)?.name}</b> · {L[a.status]}{a.absentReason ? <> — {L.wajah}: <b>{a.absentReason}</b></> : ''}</p>)}
          {!abs.length && <p className="muted">{L.empty}</p>}
        </div>; })()}
      {site && <div className="card mb"><MalikPaisayPanel c={c} project={site} /><MushtarkaPanel c={c} project={site} /></div>}
      {reminders.installments.length > 0 && (
        <div className="card mb" style={{ borderColor: 'var(--danger)' }}><h3><Icon name="bell" />{L.reminders}</h3>
          {reminders.installments.map(i => <p key={i.id}>
            <span className={'chip ' + (installmentStatus(i, td) === 'overdue' ? 'chip-red' : 'chip-amber')}>
              {installmentStatus(i, td) === 'overdue' ? L.overdue : L.dueSoon}</span>{' '}
            {i.label} — <b className="num">{fmtRs(i.amount)}</b> · <span className="num">{i.dueDate}</span></p>)}
          <div className="row wrap">
            <button className="btn btn-accent" onClick={() => c.setTab('send')}><Icon name="chat" />{L.sendAll}</button>
            {'Notification' in window && Notification.permission !== 'granted' && (
              <button className="btn" onClick={async () => {
                const perm = await Notification.requestPermission();
                if (perm === 'granted') new Notification(L.app, { body: `${reminders.installments.length} ${L.reminders}` });
                c.showToast(perm === 'granted' ? '✓' : '✗');
              }}><Icon name="bell" />{L.notifications}</button>)}
          </div>
        </div>
      )}
      {(overdue.length > 0 || upcoming.length > 0) && (
        <div className="card mb"><h3>{L.installment}</h3>
          {overdue.map(i => <p key={i.id}><span className="chip chip-red">{L.overdue}</span> {i.label} — <b className="num">{fmtRs(i.amount)}</b> · <span className="num">{i.dueDate}</span></p>)}
          {upcoming.slice(0, 3).map(i => <p key={i.id}><span className="chip chip-blue">{L.upcoming}</span> {i.label} — <b className="num">{fmtRs(i.amount)}</b> · <span className="num">{i.dueDate}</span></p>)}
        </div>
      )}
    </div>
  );
}

/** Sab ki Haazri — dashboard one-click: list of ALL added mistri + mazdoor,
 *  everyone marked by default; unmark whoever should not be marked; each
 *  member's own Full/Half/Absent in the same row; one click saves all marked. */
function SabHaazriPanel({ c, onDone }: { c: Ctx; onDone: () => void }) {
  const { state, L, update } = c;
  const [date, setDate] = useState(today());
  const [rows, setRows] = useState<BatchAttRow[]>(() => defaultBatchRows(state, today(), c.siteId || '__no-site__'));
  const plan = planBatchAttendance(state, date, rows);
  const changeDate = (d: string) => { setDate(d); setRows(defaultBatchRows(state, d, c.siteId || '__no-site__')); };
  useEffect(() => { setRows(defaultBatchRows(state, date, c.siteId || '__no-site__')); /* site badle to list bhi usi site ki */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.siteId]);
  const setRow = (workerId: string, patch: Partial<BatchAttRow>) =>
    setRows(rs => rs.map(r => r.workerId === workerId ? { ...r, ...patch } : r));
  const statusLabel = (st: AttStatus) => L[st as keyof typeof L] as string ?? st;
  const apply = () => {
    if (plan.missingReasonNames.length) { c.showToast(L.chutiWajahLazmi + ' — ' + plan.missingReasonNames.join(', ')); return; }
    if (plan.lockedNames.length) { c.showToast(L.lockedBatch + ': ' + plan.lockedNames.join(', ')); return; }
    if (needsOwnerApproval({ role: c.role, date, todayStr: today() })) {
      sendApproval(c, plan.rows.filter(r => r.marked).map(r => {
        const ex = state.attendance.find(a => a.workerId === r.workerId && a.date === date && !a.voided);
        const w = state.workers.find(x => x.id === r.workerId)!;
        return { workerId: r.workerId, workerName: r.name, projectId: w.projectId, date,
          oldStatus: ex?.status, oldAmount: ex?.amount, newStatus: r.status, substituteName: r.substituteName, absentReason: r.absentReason };
      }));
      onDone(); return;
    }
    let snapshot: ReturnType<typeof applyBatchAttendance>['snapshot'] = [];
    let applied = 0;
    update(s => { const res = applyBatchAttendance(s, date, rows); snapshot = res.snapshot; applied = res.appliedCount; },
      'attendance-batch', `${date} — ${plan.markedCount} — ${fmtRs(plan.totalAmount)}`);
    if (!applied) return;
    onDone();
    c.showToast(`✓ ${L.sabHaazriDone}: ${applied} · ${fmtRs(plan.totalAmount)}`,
      () => update(s => { undoBatchAttendance(s, snapshot); }, 'attendance-batch-undo', date));
  };
  const group = (title: string, list: typeof plan.rows) => list.length > 0 && (
    <div key={title}>
      <h4 className="sab-group">{title} ({list.length})</h4>
      {list.map(r => (
        <div key={r.workerId} className={'sab-row' + (r.marked ? '' : ' sab-off')}>
          <button type="button" role="checkbox" aria-checked={r.marked} aria-label={r.name}
            className={'sab-check' + (r.marked ? ' on' : '')} disabled={c.role === 'viewer'}
            onClick={() => setRow(r.workerId, { marked: !r.marked })}>{r.marked ? '✓' : ''}</button>
          <div className="grow sab-who">
            <b className="person-name" title={r.name}>{r.name}</b> <span className="chip">{L[r.type]}</span>
            <div className="small muted num">{L.dailyRate} {fmtRs(r.rate)}
              {r.existingStatus && <> · <span className="chip chip-blue">{L.alreadyMarked}: {statusLabel(r.existingStatus)}</span></>}
              {r.substituteName && <> · <span className="chip chip-amber">{L.badli}: {r.substituteName}</span></>}
              {r.locked && <> · <span className="chip chip-red"><Icon name="lock" size={14} />{L.lockedPeriod}</span></>}
            </div>
          </div>
          <div className="sab-status">
            {(['full', 'half', 'absent'] as BatchAttStatus[]).map(st => (
              <button key={st} disabled={c.role === 'viewer' || !r.marked}
                className={'att-btn sab-btn' + (r.status === st ? ' sel-' + st : '')}
                onClick={() => setRow(r.workerId, { status: st })}>{st === 'half' ? '½ ' + L.half : L[st]}</button>
            ))}
          </div>
          <b className="num sab-amt">{r.marked ? fmtRs(r.amount) : '—'}</b>
          {r.marked && needsAbsentReason(r.status) && (
            <div className="grow" style={{ flexBasis: '100%' }}>
              <label className="small"><b>{L.chutiWajah}</b></label>
              <input className="input" placeholder={L.chutiWajahHint} value={r.absentReason ?? ''}
                disabled={c.role === 'viewer'}
                onChange={e => setRow(r.workerId, { absentReason: e.target.value })} />
              {r.missingReason && <p className="small" style={{ color: '#DC2626' }}>{L.chutiWajahLazmi}</p>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
  return (
    <section className="card mb sab-panel">
      <h3><Icon name="check" />{L.sabHaazri}{c.site ? ` — ${c.site.name}` : ''} <span className="chip chip-blue">{L.siteMembersCount}: {plan.rows.length}</span></h3>
      <p className="small muted">{L.sabHaazriHint}</p>
      <div className="date-bar">
        <input className="input num" type="date" style={{ maxWidth: 210 }} value={date} onChange={e => e.target.value && changeDate(e.target.value)} />
        <button className="btn btn-sm" onClick={() => changeDate(today())}>{L.today}</button>
        <span className="chip chip-blue">{fmtDateWeek(date, state.settings.lang)}</span>
        <span className="chip chip-green">{L.pkDate}</span>
      </div>
      <div className="row wrap mb">
        <button className="btn btn-sm" disabled={c.role === 'viewer'} onClick={() => setRows(rs => rs.map(r => ({ ...r, marked: true })))}>✓ {L.markAll}</button>
        <button className="btn btn-sm" disabled={c.role === 'viewer'} onClick={() => setRows(rs => rs.map(r => ({ ...r, marked: false })))}>✕ {L.unmarkAll}</button>
      </div>
      {group('✓ ' + L.haazirList, plan.rows.filter(r => r.marked && isPresentStatus(r.status)))}
      {group('✕ ' + L.gairHaazirList, plan.rows.filter(r => r.marked && isGairHaazirStatus(r.status)))}
      {group(L.notApplying, plan.rows.filter(r => !r.marked))}
      {!plan.rows.length && <p className="muted">{L.empty} — {L.addWorker} ({L.people})</p>}
      {plan.missingReasonNames.length > 0 && <p className="mt"><span className="chip chip-red">{L.chutiWajahLazmi} — {plan.missingReasonNames.join(', ')}</span></p>}
      {plan.lockedNames.length > 0 && <p className="mt"><span className="chip chip-red">{L.lockedBatch}: {plan.lockedNames.join(', ')}</span></p>}
      <div className="day-total sab-total">
        <Icon name="wallet" size={24} />
        <b className="grow">{L.markedCount}: <span className="num">{plan.markedCount}</span> · {L.kulRaqam}</b>
        <span className="big-num">{fmtRs(plan.totalAmount)}</span>
      </div>
      <button className="btn btn-primary sab-apply" disabled={c.role === 'viewer' || !plan.markedCount || plan.lockedNames.length > 0} onClick={apply}>
        <Icon name="check" size={24} />{L.lagayein} ({plan.markedCount})</button>
    </section>
  );
}

function isLocked(state: AppState, workerId: string, date: string) {
  return state.settlements.some(s => s.workerId === workerId && !s.unlocked && date >= s.from && date <= s.to)
    || isPayRunLocked(state, workerId, date);
}

/** Inline edit panel for one saved attendance record: fix a wrong mark in place
 *  (e.g. Full by mistake when the worker only did half a day). Shows old vs new
 *  before saving; rateUsed is preserved, so old dates keep their own rate. */
function AttendanceEditPanel({ c, rec, worker, onDone }: { c: Ctx; rec: Attendance; worker: Worker; onDone: () => void }) {
  const { L, update } = c;
  const [status, setStatus] = useState<AttStatus>(rec.status);
  const [fraction, setFraction] = useState(rec.fraction ? String(rec.fraction) : '');
  const [otHours, setOtHours] = useState(String(rec.overtimeHours ?? 1));
  const [otRate, setOtRate] = useState(String(rec.overtimeHourRate ?? Math.round(rec.rateUsed / 8)));
  const [note, setNote] = useState(rec.note ?? '');
  const [badli, setBadli] = useState(rec.substituteName ?? '');
  const [absentReason, setAbsentReason] = useState(rec.absentReason ?? '');
  const locked = isLocked(c.state, rec.workerId, rec.date);
  const edited = applyAttendanceEdit(rec, {
    status,
    fraction: fraction ? Number(fraction) : undefined,
    overtimeHours: Number(otHours) || 0,
    overtimeHourRate: Number(otRate) || undefined,
    note,
    substituteName: worker.type === 'mistri' ? undefined : badli,
    absentReason,
    otMultiplier: c.state.settings.payRules.otMultiplier,
    leavePaid: c.state.settings.payRules.leavePaid,
    holidayPaid: c.state.settings.payRules.holidayPaid,
    weeklyOffPaid: c.state.settings.payRules.weeklyOffPaid,
  });
  const oldLabel = `${L[rec.status]} ${fmtRs(rec.amount)}`;
  const newLabel = `${L[status]} ${fmtRs(edited.amount)}`;
  const badFraction = status === 'fraction' && !fraction;
  const missingReason = needsAbsentReason(status) && !absentReason.trim() && rec.status !== status;
  return (
    <div className="card mt" style={{ border: '2px solid #F59E0B' }}>
      <h3><Icon name="edit" />{L.editPanel} — {worker.name} · <span className="num">{rec.date}</span></h3>
      <p className="small"><b>{L.before}:</b> {oldLabel} &nbsp;→&nbsp; <b>{L.after}:</b> {newLabel}
        <span className="muted"> · {L.dailyRate} {fmtRs(rec.rateUsed)}</span></p>
      <div className="att-btns">
        {([['full', L.full], ['half', '½ ' + L.half], ['absent', L.absent], ['overtime', L.overtime]] as [AttStatus, string][]).map(([st, label]) => (
          <button key={st} className={'att-btn' + (status === st ? ' sel-' + st : '')} onClick={() => setStatus(st)}>{label}</button>
        ))}
      </div>
      <div className="att-btns mt">
        {([['leave', L.leave], ['holiday', L.holiday], ['weeklyoff', L.weeklyoff], ['double', L.double]] as [AttStatus, string][]).map(([st, label]) => (
          <button key={st} className={'att-btn' + (status === st ? ' sel-' + st : '')} onClick={() => setStatus(st)}>{label}</button>
        ))}
      </div>
      <div className="row wrap mt">
        <select className="input" style={{ maxWidth: 170 }} value={status === 'fraction' ? fraction : ''}
          onChange={e => { setFraction(e.target.value); if (e.target.value) setStatus('fraction'); }}>
          <option value="">{L.fraction}…</option><option value="0.5">1/2</option><option value="0.3333">1/3</option><option value="0.25">1/4</option>
        </select>
        {status === 'overtime' && <>
          <label className="small">{L.otHours}
            <input className="input num" type="number" min="0" step="0.5" style={{ maxWidth: 110 }} value={otHours} onChange={e => setOtHours(e.target.value)} /></label>
          <label className="small">Rs/hr
            <input className="input num" type="number" min="0" style={{ maxWidth: 110 }} value={otRate} onChange={e => setOtRate(e.target.value)} /></label>
        </>}
        <input className="input grow" placeholder={L.note} value={note} onChange={e => setNote(e.target.value)} />
      </div>
      {needsAbsentReason(status) && (
        <div className="mt">
          <label className="small"><b>{L.chutiWajah}</b></label>
          <input className="input" placeholder={L.chutiWajahHint} value={absentReason} onChange={e => setAbsentReason(e.target.value)} />
          {missingReason && <p className="small" style={{ color: '#DC2626' }}>{L.chutiWajahLazmi}</p>}
        </div>
      )}
      {worker.type !== 'mistri' && (
        <div className="badli-row mt">
          <label className="small"><b>{L.badliBanda}</b></label>
          <input className="input" placeholder={L.badliHint} value={badli} onChange={e => setBadli(e.target.value)} />
          {badli.trim() && <span className="chip chip-amber">{L.aajGaya}: {badli.trim()} ({L.asalBanda}: {worker.name})</span>}
        </div>
      )}
      <div className="row wrap mt">
        <button className="btn btn-primary" disabled={badFraction || missingReason || c.role === 'viewer' || locked} onClick={() => {
          if (needsOwnerApproval({ role: c.role, date: rec.date, todayStr: today(), existing: rec, newStatus: edited.status })) {
            sendApproval(c, [{ workerId: worker.id, workerName: worker.name, projectId: worker.projectId, date: rec.date,
              oldStatus: rec.status, oldAmount: rec.amount, newStatus: edited.status,
              fraction: edited.fraction, overtimeHours: edited.overtimeHours, note: edited.note,
              substituteName: edited.substituteName, absentReason: edited.absentReason }]);
            onDone(); return;
          }
          const old = structuredClone(rec);
          update(s => { Object.assign(s.attendance.find(a => a.id === rec.id)!, edited); }, 'attendance-edit', `${worker.name} — ${rec.date}`, oldLabel, newLabel);
          c.showToast('✓ ' + L.save, () => update(s => { Object.assign(s.attendance.find(a => a.id === rec.id)!, old); }, 'attendance-edit-undo', `${worker.name} — ${rec.date}`));
          onDone();
        }}>✓ {L.save}</button>
        <button className="btn" onClick={onDone}>{L.cancel}</button>
        {locked && <span className="chip chip-red">{L.lockedPeriod}</span>}
      </div>
    </div>
  );
}

/** "Hatayi gayi" — every voided (removed) item in one place, with Restore. Nothing is hard-deleted. */
function RemovedView(c: Ctx) {
  const { state, L, update } = c;
  const items = removedItems(state, c.site?.id);
  const restore = (item: ReturnType<typeof removedItems>[number]) => {
    const action = item.collection === 'attendance' ? 'attendance-void-undo' : (item.collection === 'workers' || item.collection === 'owners') ? 'person-restore' : 'void-undo';
    const setVoid = (s: AppState, v: boolean) => {
      if (item.collection === 'attendance') s.attendance.find(a => a.id === item.id)!.voided = v;
      else if (item.collection === 'workerPayments') s.workerPayments.find(a => a.id === item.id)!.voided = v;
      else if (item.collection === 'ownerPayments') s.ownerPayments.find(a => a.id === item.id)!.voided = v;
      else if (item.collection === 'expenses') s.expenses.find(a => a.id === item.id)!.voided = v;
      else if (item.collection === 'variations') s.variations.find(a => a.id === item.id)!.voided = v;
      else if (item.collection === 'naapEntries') s.naapEntries.find(a => a.id === item.id)!.voided = v;
      else if (item.collection === 'stockEntries') s.stockEntries.find(a => a.id === item.id)!.voided = v;
      else if (item.collection === 'sharedExpenses') (s.sharedExpenses ?? []).find(a => a.id === item.id)!.voided = v;
      else if (item.collection === 'installments') s.installments.find(a => a.id === item.id)!.voided = v;
      else if (item.collection === 'workers') { const w2 = s.workers.find(a => a.id === item.id)!; w2.archived = v; w2.archivedAt = v ? new Date().toISOString() : undefined; }
      else if (item.collection === 'owners') { const o2 = s.owners.find(a => a.id === item.id)!; o2.archived = v; o2.archivedAt = v ? new Date().toISOString() : undefined; }
      else s.quotations.find(a => a.id === item.id)!.voided = v;
    };
    update(s => setVoid(s, false), action, `${item.person} — ${item.date} — ${item.label}`);
    c.showToast('✓ ' + L.restoreItem, () => update(s => setVoid(s, true), action + '-undo', `${item.person} — ${item.date}`));
  };
  return (
    <div>
      <h3>{L.removed} <span className="chip chip-amber">{items.length}</span></h3>
      {!items.length && <div className="card muted">{L.removedEmpty}</div>}
      {items.map(it => (
        <div key={it.collection + it.id} className={'card mb' + ((it.collection === 'workers' || it.collection === 'owners') ? '' : ' voided')}>
          <div className="row wrap">
            <div className="grow">
              <b>{it.person || it.label}</b>
              {it.date && <div className="small muted num">{it.date} · {weekdayName(it.date, state.settings.lang)}</div>}
              <div className="small muted">{(it.collection === 'workers' || it.collection === 'owners') ? L.removePerson : it.label}{it.detail ? ` — ${it.detail}` : ''}{it.amount ? ` · ${L.baqaya} ${fmtRs(it.amount)}` : ''}</div>
              {it.voidedAt && <div className="small muted num">{L.removedBy} {pkStamp(it.voidedAt)}</div>}
            </div>
            <span className="chip chip-red">{L.void}</span>
          </div>
          <div className="row wrap mt">
            <button className="btn btn-sm btn-primary" disabled={c.role === 'viewer' || (it.collection !== 'attendance' && c.role !== 'owner')} onClick={() => restore(it)}>↺ {L.restoreItem}</button>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * "Banda Hatayein" (Remove Person): soft-remove only (void-never-delete).
 * Person disappears from people/attendance/send queue/pay run, but ALL
 * history and balance stay; restore from "Hatayi gayi" (Removed). Owner only.
 */
function removePerson(c: Ctx, personId: string, name: string, balance: number, after?: () => void) {
  const { L, update } = c;
  const warn = balance !== 0 ? `${name} — ${L.baqaya}: ${fmtRs(balance)}\n${L.removePersonWarn}` : `${name} — ${L.removePerson}?`;
  if (!confirm(warn)) return;
  const setArchived = (s: AppState, v: boolean) => {
    const t2 = s.workers.find(x => x.id === personId) ?? s.owners.find(x => x.id === personId);
    if (t2) { t2.archived = v; t2.archivedAt = v ? new Date().toISOString() : undefined; }
  };
  update(s => setArchived(s, true), 'person-remove', `${name} — ${L.baqaya} ${fmtRs(balance)}`);
  c.showToast('✓ ' + L.personRemoved, () => update(s => setArchived(s, false), 'person-restore', name));
  after?.();
}

/**
 * "Pichli Haazri — Ek Click Mein" (Backfill Attendance): a person added late
 * gets past attendance in one click — copied from another worker's pattern
 * (same days/statuses) or a date range with one status. Mistri and
 * Mazdoor/Helper are listed separately (alag alag), each with their own rate.
 * Preview first; existing days are never overwritten; locked dates skipped.
 */
function BackfillPanel({ c, initialWorkerId, onDone }: { c: Ctx; initialWorkerId?: string; onDone: () => void }) {
  const { state, L, update } = c;
  const daily = (c.site ? siteWorkers(state, c.site.id) : []).filter(w => w.kind === 'daily' && w.type !== 'supplier');
  const mistris = daily.filter(w => w.type === 'mistri');
  const mazdoors = daily.filter(w => w.type !== 'mistri');
  const shiftDay = (base: string, days: number) => { const d = new Date(base + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
  const [workerId, setWorkerId] = useState(initialWorkerId && daily.some(w => w.id === initialWorkerId) ? initialWorkerId : '');
  const [mode, setMode] = useState<BackfillMode>('copy');
  const [sourceId, setSourceId] = useState('');
  const [from, setFrom] = useState(shiftDay(today(), -6));
  const [to, setTo] = useState(today());
  const [status, setStatus] = useState<AttStatus>('full');
  const [skipSundays, setSkipSundays] = useState(true);
  const [absentReason, setAbsentReason] = useState('');
  const target = daily.find(w => w.id === workerId);
  // Source list: same group first (mistri copies mistri, mazdoor copies mazdoor).
  const sourceGroups = target?.type === 'mistri'
    ? [{ label: L.mistri, list: mistris }, { label: L.mazdoorHelper, list: mazdoors }]
    : [{ label: L.mazdoorHelper, list: mazdoors }, { label: L.mistri, list: mistris }];
  const effectiveSource = sourceId && sourceId !== workerId ? sourceId
    : sourceGroups.flatMap(g => g.list).find(w => w.id !== workerId)?.id ?? '';
  const plan = workerId && (mode === 'range' || effectiveSource)
    ? planBackfill(state, { workerId, from, to, mode, status, skipSundays, sourceWorkerId: effectiveSource || undefined, absentReason })
    : null;
  const personBtn = (w: Worker, selected: boolean, onPick: () => void) => (
    <button key={w.id} className={'btn btn-sm' + (selected ? ' btn-primary' : '')} onClick={onPick}>
      {w.name} · <span className="num">{fmtRs(w.dailyRate)}</span>
    </button>
  );
  const apply = () => {
    if (!plan || !target || !plan.createCount) return;
    if (c.role !== 'owner') {
      sendApproval(c, plan.days.filter(d => d.action === 'create').map(d => ({
        workerId: target.id, workerName: target.name, projectId: target.projectId, date: d.date,
        newStatus: d.status, fraction: d.fraction, overtimeHours: d.overtimeHours, absentReason: d.absentReason,
      })));
      onDone(); return;
    }
    const ids: string[] = [];
    update(s => {
      // Re-plan against current state so a stale preview can never overwrite a record.
      const fresh = planBackfill(s, { workerId, from, to, mode, status, skipSundays, sourceWorkerId: effectiveSource || undefined, absentReason });
      ids.push(...applyBackfillPlan(s, fresh));
    }, 'attendance-backfill', `${target.name} — ${from} → ${to} — ${plan.createCount} din — ${fmtRs(plan.totalAmount)}${mode === 'copy' ? ` — copy: ${daily.find(w => w.id === effectiveSource)?.name ?? ''}` : ` — ${status}`}`);
    c.showToast(`✓ ${L.backfillDone}: ${plan.createCount} · ${fmtRs(plan.totalAmount)}`,
      () => update(s => { voidAttendanceBatch(s, ids); }, 'attendance-backfill-undo', `${target.name} — ${from} → ${to}`));
    onDone();
  };
  return (
    <div className="card mb" style={{ border: '2px solid #0F766E' }}>
      <h3><Icon name="check" />{L.backfill}</h3>
      <p className="small muted">{L.backfillHint}</p>
      <p className="f">{L.choosePerson}</p>
      <p className="small"><b>{L.mistri}</b></p>
      <div className="row wrap">{mistris.map(w => personBtn(w, w.id === workerId, () => setWorkerId(w.id)))}{!mistris.length && <span className="muted small">{L.empty}</span>}</div>
      <p className="small mt"><b>{L.mazdoorHelper}</b></p>
      <div className="row wrap">{mazdoors.map(w => personBtn(w, w.id === workerId, () => setWorkerId(w.id)))}{!mazdoors.length && <span className="muted small">{L.empty}</span>}</div>
      <div className="row wrap mt">
        <button className={'btn' + (mode === 'copy' ? ' btn-primary' : '')} onClick={() => setMode('copy')}>{L.backfillCopy}</button>
        <button className={'btn' + (mode === 'range' ? ' btn-primary' : '')} onClick={() => setMode('range')}>{L.backfillRange}</button>
      </div>
      {mode === 'copy' && target && <>
        <p className="f mt">{L.copyFrom}</p>
        {sourceGroups.map(g => (
          <div key={g.label}>
            <p className="small"><b>{g.label}</b></p>
            <div className="row wrap">{g.list.filter(w => w.id !== workerId).map(w => personBtn(w, w.id === effectiveSource, () => setSourceId(w.id)))}
              {!g.list.some(w => w.id !== workerId) && <span className="muted small">{L.empty}</span>}</div>
          </div>
        ))}
      </>}
      {mode === 'copy' && (
        <div className="mt">
          <label className="small"><b>{L.chutiWajah}</b> <span className="muted">({L.absent} / {L.leave})</span></label>
          <input className="input" placeholder={L.chutiWajahHint} value={absentReason} onChange={e => setAbsentReason(e.target.value)} />
        </div>
      )}
      <div className="grid2 mt">
        <div><label className="f">{L.dateFrom}</label><input className="input num" type="date" value={from} onChange={e => setFrom(e.target.value)} /></div>
        <div><label className="f">{L.dateTo}</label><input className="input num" type="date" value={to} onChange={e => setTo(e.target.value)} /></div>
      </div>
      {mode === 'range' && <>
        <div className="att-btns">
          {([['full', L.full], ['half', '½ ' + L.half], ['absent', L.absent], ['leave', L.leave]] as [AttStatus, string][]).map(([st, label]) => (
            <button key={st} className={'att-btn' + (status === st ? ' sel-' + st : '')} onClick={() => setStatus(st)}>{label}</button>
          ))}
        </div>
        <div className="att-btns mt">
          {([['holiday', L.holiday], ['weeklyoff', L.weeklyoff]] as [AttStatus, string][]).map(([st, label]) => (
            <button key={st} className={'att-btn' + (status === st ? ' sel-' + st : '')} onClick={() => setStatus(st)}>{label}</button>
          ))}
        </div>
        {needsAbsentReason(status) && (
          <div className="mt">
            <label className="small"><b>{L.chutiWajah}</b></label>
            <input className="input" placeholder={L.chutiWajahHint} value={absentReason} onChange={e => setAbsentReason(e.target.value)} />
            {!absentReason.trim() && <p className="small" style={{ color: '#DC2626' }}>{L.chutiWajahLazmi}</p>}
          </div>
        )}
        <label className="row mt" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={skipSundays} onChange={e => setSkipSundays(e.target.checked)} style={{ width: 22, height: 22 }} />
          <span>{L.skipSunday}</span>
        </label>
      </>}
      {plan && target && (
        <div className="mt">
          <p className="f">{L.backfillPreview} — {target.name}</p>
          <p>
            <span className="chip chip-green">{L.newDays}: {plan.createCount} · {fmtRs(plan.totalAmount)}</span>{' '}
            {plan.existingCount > 0 && <span className="chip chip-amber">{L.alreadyThere}: {plan.existingCount}</span>}{' '}
            {plan.lockedCount > 0 && <span className="chip chip-red">{L.lockedSkip}: {plan.lockedCount}</span>}{' '}
            {plan.skippedSundayCount > 0 && <span className="chip chip-blue">{L.skipSunday}: {plan.skippedSundayCount}</span>}{' '}
            {plan.noSourceCount > 0 && <span className="chip">{L.noSourceDay}: {plan.noSourceCount}</span>}{' '}
            {plan.noReasonCount > 0 && <span className="chip chip-red">{L.noReasonDay}: {plan.noReasonCount} — {L.chutiWajahLazmi}</span>}
          </p>
          <div style={{ maxHeight: 280, overflowY: 'auto' }}>
            {plan.days.map(d => (
              <div key={d.date} className="row wrap" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span className="grow num">{d.date} · {weekdayName(d.date, state.settings.lang)}</span>
                <span className="chip">{L[d.status]}</span>
                {d.action === 'create'
                  ? <b className="num">{fmtRs(d.amount)}</b>
                  : <span className={'chip ' + (d.action === 'existing' ? 'chip-amber' : d.action === 'locked' ? 'chip-red' : 'chip-blue')}>
                      {d.action === 'existing' ? L.alreadyThere : d.action === 'locked' ? L.lockedSkip : d.action === 'skipped-sunday' ? L.skipSunday : d.action === 'no-reason' ? L.noReasonDay : L.noSourceDay}
                    </span>}
              </div>
            ))}
            {!plan.days.length && <p className="muted">{L.empty}</p>}
          </div>
        </div>
      )}
      <div className="row wrap mt">
        <button className="btn btn-accent" disabled={c.role === 'viewer' || !plan?.createCount} onClick={apply}>
          ✓ {L.applyBackfill}{plan ? ` (${plan.createCount} · ${fmtRs(plan.totalAmount)})` : ''}
        </button>
        <button className="btn" onClick={onDone}>{L.cancel}</button>
      </div>
    </div>
  );
}

function AttendanceView(c: Ctx) {
  const { state, L, update, site } = c;
  const [date, setDate] = useState(today());
  const [editId, setEditId] = useState<string | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const [showBackfill, setShowBackfill] = useState(false);
  const [reasonDraft, setReasonDraft] = useState<Record<string, string>>({});
  const [pendingAbsent, setPendingAbsent] = useState<Record<string, AttStatus>>({});
  const removedCount = removedItems(state, site?.id).length;
  const workers = (site ? siteWorkers(state, site.id) : []).filter(w => w.kind === 'daily' && w.type !== 'supplier');
  const dayTotal = attendanceDayTotal(state, date, site?.id);
  const shift = (days: number) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); setDate(d.toISOString().slice(0, 10)); };

  const setStatus = (workerId: string, status: AttStatus, extra: { fraction?: number; overtimeHours?: number; note?: string; substituteName?: string; absentReason?: string } = {}) => {
    const w = state.workers.find(x => x.id === workerId)!;
    if (isLocked(state, workerId, date)) { c.showToast( L.lockedPeriod); return; }
    const existingNow = state.attendance.find(a => a.workerId === workerId && a.date === date);
    // Nayi gair haazir/chuti: wajah lazmi — baghair wajah save nahi hoga.
    // Purani absent (usi status) baghair wajah ke waisi hi rehti hai.
    if (needsAbsentReason(status) && existingNow?.status !== status) {
      const reason = (extra.absentReason ?? reasonDraft[workerId] ?? '').trim();
      if (!reason) {
        setPendingAbsent(m => ({ ...m, [workerId]: status }));
        c.showToast(L.chutiWajahLazmi);
        return;
      }
      extra = { ...extra, absentReason: reason };
    }
    if (needsOwnerApproval({ role: c.role, date, todayStr: today(), existing: existingNow, newStatus: status })) {
      sendApproval(c, [{ workerId, workerName: w.name, projectId: w.projectId, date,
        oldStatus: existingNow && !existingNow.voided ? existingNow.status : undefined,
        oldAmount: existingNow && !existingNow.voided ? existingNow.amount : undefined,
        newStatus: status, fraction: extra.fraction, overtimeHours: extra.overtimeHours,
        note: extra.note, substituteName: extra.substituteName, absentReason: extra.absentReason }]);
      return;
    }
    update(s => {
      const existing = s.attendance.find(a => a.workerId === workerId && a.date === date);
      const rate = resolveAttendanceRate(existing, s.rateHistory, w, date);
      const pr = s.settings.payRules;
      const otRate = w.overtimeHourRate ?? otHourRate(rate, pr.otMultiplier);
      const amount = attendanceAmount(status, rate, { fraction: extra.fraction ?? existing?.fraction, overtimeHours: extra.overtimeHours ?? existing?.overtimeHours ?? 1, overtimeHourRate: otRate, otMultiplier: pr.otMultiplier, leavePaid: pr.leavePaid, holidayPaid: pr.holidayPaid, weeklyOffPaid: pr.weeklyOffPaid });
      // Badli banda (mazdoor/helper only): '' clears back to the person himself;
      // status changes preserve the saved name. Dihaadi stays in w's khata.
      const sub = w.type === 'mistri' ? undefined
        : extra.substituteName !== undefined ? (extra.substituteName.trim() || undefined)
        : existing?.substituteName;
      const rec = { id: existing?.id ?? uid(), workerId, projectId: w.projectId, date, status, fraction: extra.fraction ?? existing?.fraction, overtimeHours: extra.overtimeHours ?? existing?.overtimeHours, overtimeHourRate: otRate, rateUsed: rate, amount, note: extra.note ?? existing?.note, substituteName: sub, absentReason: needsAbsentReason(status) ? (extra.absentReason ?? existing?.absentReason) : undefined, voided: false };
      if (existing) Object.assign(existing, rec); else s.attendance.push(rec);
    }, 'attendance', `${w.name} — ${date} — ${status}${extra.substituteName?.trim() ? ` — Badli: ${extra.substituteName.trim()}` : ''}`);
  };
  /** Remove a wrongly-marked attendance (void, never hard-delete) with 8s Undo. Owner + Munshi; Viewer is blocked by kindForAction('attendance-void'). */
  const voidAttendance = (workerId: string) => {
    const w = state.workers.find(x => x.id === workerId)!;
    if (isLocked(state, workerId, date)) { c.showToast(L.lockedPeriod); return; }
    const id = state.attendance.find(a => a.workerId === workerId && a.date === date && !a.voided)?.id;
    if (!id) return;
    const recNow = state.attendance.find(a => a.id === id)!;
    if (needsOwnerApproval({ role: c.role, date, todayStr: today(), existing: recNow, voidIt: true })) {
      sendApproval(c, [{ workerId, workerName: w.name, projectId: w.projectId, date,
        oldStatus: recNow.status, oldAmount: recNow.amount, voidIt: true }]);
      return;
    }
    if (!confirm(L.removeAtt + '?')) return;
    update(s => { s.attendance.find(a => a.id === id)!.voided = true; }, 'attendance-void', `${w.name} — ${date}`);
    c.showToast('✓ ' + L.void, () => update(s => { s.attendance.find(a => a.id === id)!.voided = false; }, 'attendance-void-undo', `${w.name} — ${date}`));
  };
  const markAllFull = () => workers.forEach(w => setStatus(w.id, 'full'));
  const copyYesterday = () => {
    const y = new Date(date + 'T00:00:00Z'); y.setUTCDate(y.getUTCDate() - 1); const yd = y.toISOString().slice(0, 10);
    let n = 0;
    let skipped = 0;
    workers.forEach(w => { const prev = state.attendance.find(a => a.workerId === w.id && a.date === yd && !a.voided);
      if (!prev) return;
      if (needsAbsentReason(prev.status) && !prev.absentReason) { skipped++; setPendingAbsent(m => ({ ...m, [w.id]: prev.status })); return; }
      setStatus(w.id, prev.status, { fraction: prev.fraction, overtimeHours: prev.overtimeHours, absentReason: prev.absentReason }); n++; });
    c.showToast(skipped ? `${L.chutiWajahLazmi} — ${skipped}` : n ? `✓ ${n}` : L.empty);
  };
  const btns: { st: AttStatus; label: string }[] = [
    { st: 'full', label: L.full }, { st: 'half', label: '½ ' + L.half },
    { st: 'absent', label: L.absent }, { st: 'overtime', label: L.overtime },
  ];
  const btns2: { st: AttStatus; label: string }[] = [
    { st: 'leave', label: L.leave }, { st: 'holiday', label: L.holiday },
    { st: 'weeklyoff', label: L.weeklyoff }, { st: 'double', label: L.double },
  ];
  return (
    <div>
      <h2 className="section-title"><Icon name="check" size={26} />{L.attendance}{site ? ` — ${site.name}` : ''} <span className="chip chip-blue">{L.siteMembersCount}: {workers.length}</span></h2>
      <div className="date-bar">
        <button className="icon-btn" aria-label="previous day" onClick={() => shift(-1)}>‹</button>
        <input className="input num" type="date" style={{ maxWidth: 210 }} value={date} onChange={e => setDate(e.target.value)} />
        <button className="icon-btn" aria-label="next day" onClick={() => shift(1)}>›</button>
        <button className="btn btn-sm" onClick={() => setDate(today())}>{L.today}</button>
        <span className="chip chip-blue">{fmtDateWeek(date, state.settings.lang)}</span>
        <span className="chip chip-green">{L.pkDate}</span>
      </div>
      <div className="row wrap mb">
        <button className="btn btn-primary" onClick={markAllFull}><Icon name="check" />{L.markAllFull}</button>
        <button className="btn" onClick={copyYesterday}><Icon name="copy" />{L.copyYesterday}</button>
        <button className={'btn' + (showRemoved ? ' btn-accent' : '')} onClick={() => { setShowRemoved(!showRemoved); setShowBackfill(false); }}>{L.removed} <span className="chip chip-amber">{removedCount}</span></button>
        <button className={'btn' + (showBackfill ? ' btn-accent' : '')} disabled={c.role === 'viewer'} onClick={() => { setShowBackfill(!showBackfill); setShowRemoved(false); }}><Icon name="check" />{L.backfill}</button>
      </div>
      <p className="small muted">{L.attendance}: {L.full} = {L.dailyRate} · {L.half} = {L.dailyRate} ÷ 2</p>
      {showBackfill ? <BackfillPanel c={c} onDone={() => setShowBackfill(false)} />
        : showRemoved ? <RemovedView {...c} /> : <>
      {(() => {
        const groups = site ? dayAttendanceGroups(state, date, site.id) : { present: [], absent: [], unmarked: [] };
        const renderWorker = (w: Worker) => {
        const rec = state.attendance.find(a => a.workerId === w.id && a.date === date);
        const activeRec = rec && !rec.voided ? rec : undefined;
        const status: AttStatus | undefined = activeRec?.status; // sirf lagi hui haazri haazir list mein
        const rate = activeRec?.rateUsed ?? rateForDate(state.rateHistory, w.id, date, w.dailyRate);
        const amount = activeRec?.amount ?? 0;
        const led = workerLedger(state, w.id);
        const locked = isLocked(state, w.id, date);
        return (
          <div key={w.id} className="card att-card">
            <div className="att-head">
              <Avatar name={w.name} />
              <div className="grow att-who"><b className="person-name" title={w.name}>{w.name}</b>
                <span className="chip">{L[w.type]}</span>{locked && <span className="chip chip-red"><Icon name="lock" size={15} />{L.lockedPeriod}</span>}
              </div>
              <div className="att-amount">{fmtRs(amount)}</div>
            </div>
            <div className="att-meta num"><span>{L.dailyRate} <b>{fmtRs(rate)}</b></span><span>{L.kulDihaadiyan} <b>{fmtDihaadi(led.dihaadi)}</b></span><span>{L.earned} <b>{fmtRs(led.earned)}</b></span><span>{L.paid} <b>{fmtRs(led.paid)}</b></span><span>{L.balance} <b className={led.balance < 0 ? 'neg' : 'pos'}>{fmtRs(led.balance)}</b></span></div>
            {w.type !== 'mistri' && activeRec?.substituteName && (
              <div className="mt"><span className="chip chip-amber">{L.aajGaya}: {activeRec.substituteName} ({L.asalBanda}: {w.name})</span></div>
            )}
            {activeRec?.absentReason && (
              <div className="mt"><span className="chip chip-red">{L.wajah}: {activeRec.absentReason}</span></div>
            )}
            {(pendingAbsent[w.id] || (activeRec && needsAbsentReason(activeRec.status))) && (
              <div className="mt">
                <label className="small"><b>{L.chutiWajah}</b></label>
                <div className="row wrap">
                  <input className="input grow" placeholder={L.chutiWajahHint}
                    value={reasonDraft[w.id] ?? activeRec?.absentReason ?? ''}
                    disabled={c.role === 'viewer' || locked}
                    onChange={e => setReasonDraft(m => ({ ...m, [w.id]: e.target.value }))} />
                  <button className="btn btn-sm btn-primary" disabled={c.role === 'viewer' || locked}
                    onClick={() => {
                      const st = pendingAbsent[w.id] ?? activeRec!.status;
                      const reason = (reasonDraft[w.id] ?? activeRec?.absentReason ?? '').trim();
                      if (!reason) { c.showToast(L.chutiWajahLazmi); return; }
                      setStatus(w.id, st, { absentReason: reason });
                      setPendingAbsent(m => { const n = { ...m }; delete n[w.id]; return n; });
                    }}>✓ {L.saveGairHaazir}</button>
                </div>
                {pendingAbsent[w.id] && !(reasonDraft[w.id] ?? '').trim() && <p className="small" style={{ color: '#DC2626' }}>{L.chutiWajahLazmi}</p>}
              </div>
            )}
            <div className="att-btns mt">
              {btns.map(b => (
                <button key={b.st} disabled={c.role === 'viewer'} className={'att-btn' + (status === b.st ? ' sel-' + b.st : '')} onClick={() => setStatus(w.id, b.st)}>{b.label}</button>
              ))}
            </div>
            <div className="att-btns mt">
              {btns2.map(b => (
                <button key={b.st} disabled={c.role === 'viewer'} className={'att-btn' + (status === b.st ? ' sel-' + b.st : '')} onClick={() => setStatus(w.id, b.st)}>{b.label}</button>
              ))}
            </div>
            {activeRec && ['leave', 'holiday', 'weeklyoff', 'double'].includes(activeRec.status) && (
              <p className="small mt">{L[activeRec.status]} — {fmtRs(activeRec.amount)} {activeRec.status === 'double' ? '· 2× ' + L.dailyRate : ''}</p>
            )}
            <div className="row wrap mt">
              <select className="input" disabled={c.role === 'viewer'} style={{ maxWidth: 170 }} value={status === 'fraction' ? String(activeRec?.fraction ?? '') : ''}
                onChange={e => e.target.value && setStatus(w.id, 'fraction', { fraction: Number(e.target.value) })}>
                <option value="">{L.fraction}…</option><option value="0.3333">1/3</option><option value="0.25">1/4</option>
              </select>
              {status === 'overtime' && (
                <label className="small">{L.overtime} (hours)
                  <input className="input num" type="number" min="0" step="0.5" style={{ maxWidth: 110 }} value={activeRec?.overtimeHours ?? 1}
                    onChange={e => setStatus(w.id, 'overtime', { overtimeHours: Number(e.target.value) || 0 })} />
                  <span className="muted num"> {fmtRs(activeRec?.overtimeHourRate ?? w.overtimeHourRate ?? otHourRate(rate, state.settings.payRules.otMultiplier))}/hr</span>
                  <input className="input num" type="number" min="0" aria-label="overtime hour rate" style={{ maxWidth: 110 }}
                    defaultValue={w.overtimeHourRate ?? otHourRate(rate, state.settings.payRules.otMultiplier)} disabled={c.role !== 'owner'}
                    onBlur={e => { const v = num(e.target.value); if (v) update(s2 => { s2.workers.find(x => x.id === w.id)!.overtimeHourRate = v; }, 'rate-change', `${w.name} overtime/hr`, fmtRs(w.overtimeHourRate ?? otHourRate(rate, state.settings.payRules.otMultiplier)), fmtRs(v)); }} />
                </label>
              )}
              <input className="input grow" placeholder={L.note} defaultValue={activeRec?.note ?? ''} disabled={c.role === 'viewer' || rec?.voided}
                onBlur={e => { if (e.target.value !== (activeRec?.note ?? '')) setStatus(w.id, status ?? 'full', { note: e.target.value }); }} />
              {!activeRec && !rec?.voided && <button className="btn btn-sm btn-primary" onClick={() => setStatus(w.id, 'full')}>✓ {L.save}</button>}
              {rec && <button className="btn btn-sm" disabled={c.role === 'viewer' || locked} onClick={() => setEditId(rec.id)}>✎ {L.editAtt}</button>}
              {activeRec && <button className="btn btn-sm" disabled={c.role === 'viewer' || locked} onClick={() => voidAttendance(w.id)}>✕ {L.removeAtt}</button>}
            </div>
            {w.type !== 'mistri' && (
              <div className="badli-row mt">
                <label className="small" htmlFor={'badli-' + w.id}><b>{L.badliBanda}</b></label>
                <input id={'badli-' + w.id} className="input" placeholder={L.badliHint} key={w.id + date + (activeRec?.substituteName ?? '')}
                  defaultValue={activeRec?.substituteName ?? ''} disabled={c.role === 'viewer' || locked || rec?.voided}
                  onBlur={e => {
                    const v = e.target.value.trim();
                    if (v === (activeRec?.substituteName ?? '')) return;
                    const old = activeRec?.substituteName ?? '';
                    setStatus(w.id, status ?? 'full', { substituteName: v });
                    c.showToast(v ? `✓ ${L.badli}: ${v}` : '✓ ' + w.name,
                      () => setStatus(w.id, status ?? 'full', { substituteName: old }));
                  }} />
              </div>
            )}
            {editId && rec?.id === editId && <AttendanceEditPanel c={c} rec={rec} worker={w} onDone={() => setEditId(null)} />}
          </div>
        );
        };
        const section = (title: string, list: Worker[]) => list.length > 0 && (
          <div key={title}>
            <h3 className="sab-group">{title} ({list.length})</h3>
            {list.map(renderWorker)}
          </div>
        );
        return <>
          {section('✓ ' + L.haazirList, groups.present.map(x => x.worker))}
          {section('✕ ' + L.gairHaazirList, groups.absent.map(x => x.worker))}
          {section(L.notMarkedYet, groups.unmarked)}
        </>;
      })()}
      {!workers.length && <div className="card muted">{L.empty} — {L.addWorker} ({L.people})</div>}
      <div className="day-total">
        <Icon name="wallet" size={24} />
        <b className="grow">{L.dayTotal}</b>
        <span className="big-num">{fmtRs(dayTotal)}</span>
      </div>
      </>}
    </div>
  );
}

/** Piece-rate / Naap work: measured qty × unit rate adds to earned (ledger shows Naap rows). */
function NaapForm(c: Ctx) {
  const { state, L, update, site } = c;
  const [workerId, setWorkerId] = useState(''); const [desc, setDesc] = useState('');
  const [unit, setUnit] = useState('sq ft'); const [qty, setQty] = useState(''); const [rate, setRate] = useState('');
  const [date, setDate] = useState(today());
  if (!site) return null;
  const rows = (state.naapEntries ?? []).filter(n => n.projectId === site.id && !n.voided);
  return (
    <div className="card mb"><h3><Icon name="box" />{L.naap}</h3>
      <p className="small muted">sq ft × Rs — {L.earned} {L.naap}</p>
      <div className="grid2">
        <div><label className="f">{L.worker}</label><select className="input" value={workerId} onChange={e => setWorkerId(e.target.value)}>
          <option value="">—</option>{(c.site ? siteWorkers(state, c.site.id) : []).filter(w => w.kind === 'daily' && w.type !== 'supplier').map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>
        <div><label className="f">{L.workDesc}</label><input className="input" value={desc} onChange={e => setDesc(e.target.value)} placeholder="Plaster / پلستر" /></div>
        <div><label className="f">{L.unit}</label><select className="input" value={unit} onChange={e => setUnit(e.target.value)}>
          {['sq ft', 'bricks', 'bags', 'kanal', 'ft', 'day'].map(u => <option key={u}>{u}</option>)}</select></div>
        <div><label className="f">{L.qtyShort}</label><input className="input num" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></div>
        <div><label className="f">{L.unitRate}</label><input className="input num" inputMode="numeric" value={rate} onChange={e => setRate(e.target.value)} /></div>
        <div><label className="f">{L.date}</label><input className="input num" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      </div>
      <p className="mt">{L.total}: <b className="num">{fmtRs(Math.round((Number(qty) || 0) * num(rate)))}</b></p>
      <button className="btn btn-primary" disabled={!workerId || !desc || !(Number(qty) > 0) || !num(rate) || c.role === 'viewer'} onClick={() => {
        const w = state.workers.find(x => x.id === workerId)!;
        const amt = Math.round((Number(qty) || 0) * num(rate));
        update(s => s.naapEntries.push({ id: uid(), workerId, projectId: site.id, date, description: desc, unit, qty: Number(qty), unitRate: num(rate), amount: amt, voided: false }),
          'naap', `${w.name} — ${desc} ${qty} ${unit} × ${fmtRs(num(rate))} = ${fmtRs(amt)}`);
        setDesc(''); setQty(''); setRate(''); c.success('✓ ' + L.save);
      }}>✓ {L.save}</button>
      <div className="mt">
        {rows.map(n => { const w = state.workers.find(x => x.id === n.workerId); return (
          <div key={n.id} className={'row wrap ' + (n.voided ? 'voided' : '')}>
            <span className="grow"><span className="num">{n.date} · {weekdayName(n.date, state.settings.lang)}</span> · {w?.name} · {n.description} — {n.qty} {n.unit} × {fmtRs(n.unitRate)}</span>
            <b className="num">{fmtRs(n.amount)}</b>
            {n.voided ? <><span className="chip chip-red">{L.void}</span>
              <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() => {
                update(s => { s.naapEntries.find(x => x.id === n.id)!.voided = false; }, 'void-undo', `${w?.name} Naap`);
                c.showToast('✓ ' + L.restoreItem);
              }}>↺ {L.restoreItem}</button></> :
              <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() => {
                update(s => { s.naapEntries.find(x => x.id === n.id)!.voided = true; }, 'void', `${w?.name} Naap ${fmtRs(n.amount)}`);
                c.showToast('✓ ' + L.void, () => update(s => { s.naapEntries.find(x => x.id === n.id)!.voided = false; }, 'void-undo', `${w?.name} Naap`));
              }}>{L.voidIt}</button>}
          </div>); })}
      </div>
    </div>
  );
}

function Money(c: Ctx) {
  const { state, L, update, site } = c;
  const [wpWorker, setWpWorker] = useState(''); const [wpAmt, setWpAmt] = useState('');
  const [wpType, setWpType] = useState<'advance' | 'weekly' | 'final' | 'payment'>('weekly');
  const [wpDate, setWpDate] = useState(today()); const [wpNote, setWpNote] = useState('');
  const [expCat, setExpCat] = useState('Cement'); const [expAmt, setExpAmt] = useState('');
  const [expSupplier, setExpSupplier] = useState(''); const [expDate, setExpDate] = useState(today()); const [expNote, setExpNote] = useState('');
  const [varDesc, setVarDesc] = useState(''); const [varAmt, setVarAmt] = useState('');
  const [showRemovedMoney, setShowRemovedMoney] = useState(false);
  const [instLabel, setInstLabel] = useState(''); const [instAmt, setInstAmt] = useState(''); const [instDate, setInstDate] = useState(today());
  const photoRef = useRef<string>(''); const expPhotoRef = useRef<string>('');
  if (!site) return <div className="card muted">{L.empty} — {L.addSite} ({L.people})</div>;
  const tot = projectTotals(state, site);
  const owner = state.owners.find(o => o.id === site.ownerId);
  const pct = tot.contractTotal ? Math.min(100, Math.round(tot.received / tot.contractTotal * 100)) : 0;
  const readPhoto = (f: File | undefined, target: { current: string } = photoRef) => { if (!f) return; const r = new FileReader(); r.onload = () => { target.current = String(r.result); c.showToast('✓'); }; r.readAsDataURL(f); };
  const slip = (name: string, amount: number, date: string, balance: number) => printHtml('Raseed',
    `<h1>${escHtml(signatureName(state))}</h1><p>${escHtml(state.profile.phone)} ${escHtml(state.profile.address)}</p><p>${escHtml(ownerSignatureLine(state))}</p>
     <table><tr><td>${L.name}</td><td><b>${escHtml(name)}</b></td></tr><tr><td>${L.date}</td><td>${date}</td></tr>
     <tr><td>${L.amount}</td><td class="big">${fmtRs(amount)}</td></tr>
     <tr><td>${L.balance}</td><td class="big">${fmtRs(balance)}</td></tr></table><p>${L.site}: ${escHtml(site.name)}</p>`);
  const voidWithUndo = (collection: 'ownerPayments' | 'workerPayments' | 'expenses' | 'variations', id: string, label: string) => {
    update(s => { (s[collection].find(x => x.id === id) as { voided: boolean }).voided = true; }, 'void', label);
    c.showToast('✓ ' + L.void, () => update(s => { (s[collection].find(x => x.id === id) as { voided: boolean }).voided = false; }, 'void-undo', label));
  };
  const restoreWithUndo = (collection: 'ownerPayments' | 'workerPayments' | 'expenses' | 'variations', id: string, label: string) => {
    update(s => { (s[collection].find(x => x.id === id) as { voided: boolean }).voided = false; }, 'void-undo', label);
    c.showToast('✓ ' + L.restoreItem);
  };
  const wp = state.workers.find(w => w.id === wpWorker);
  const wpLed = wp ? workerLedger(state, wp.id) : null;

  return (
    <div>
      <h2 className="section-title"><Icon name="wallet" size={26} />{L.money}</h2><p className="page-sub">{site.name}</p>
      <div className="row wrap mb"><button className={'btn' + (showRemovedMoney ? ' btn-accent' : '')} onClick={() => setShowRemovedMoney(!showRemovedMoney)}>{L.removed} <span className="chip chip-amber">{removedItems(state, site.id).length}</span></button></div>
      {showRemovedMoney && <div className="card mb"><RemovedView {...c} /></div>}
      <VoiceEntry {...c} />
      <div className="card mb">
        <div className="row wrap"><b className="grow">{owner?.name}</b><span className="chip">{L[site.status]}</span></div>
        <div className="progress mt mb"><div style={{ width: pct + '%' }} /></div>
        <div className="stat-grid">
          {tot.isDaily
            ? <><div><div className="muted small">{L.ownerDailyRate}</div><b className="num">{fmtRs(tot.ownerDailyRate)}</b></div>
              <div><div className="muted small">{L.earnedDihaadi}</div><b className="num">{tot.ownerDihaadi}</b></div></>
            : <div><div className="muted small">{L.contractAmount}</div><b className="num">{fmtRs(site.contractAmount)}</b></div>}
          <div><div className="muted small">{L.variationsTotal}</div><b className="num">{fmtRs(tot.variations)}</b></div>
          <div><div className="muted small">{L.totalContract}</div><b className="num">{fmtRs(tot.contractTotal)}</b></div>
          <div><div className="muted small">{L.received}</div><b className="num pos">{fmtRs(tot.received)}</b></div>
          <div><div className="muted small">{L.baqayaLena}</div><b className="num neg">{remainingText(L, tot)}</b></div>
          <div><div className="muted small">{L.labor}</div><b className="num">{fmtRs(tot.labor)}</b></div>
          <div><div className="muted small">{L.material}</div><b className="num">{fmtRs(tot.material)}</b></div>
          <div><div className="muted small">{L.profit}</div><b className={'num ' + (tot.profit >= 0 ? 'pos' : 'neg')}>{fmtRs(tot.profit)}</b></div>
        </div>
        {(tot.retention.pct > 0 || tot.retention.held > 0 || tot.retention.released > 0) && (
          <p className="small mt">{L.retention}: <b className="num">{fmtRs(tot.retention.held)}</b> ({tot.retention.pct}% · {L.receivedAmt} {fmtRs(tot.retention.gross)}) · {L.releaseRetention}: <b className="num">{fmtRs(tot.retention.released)}</b></p>
        )}
      </div>

      <div className="card mb malik-paisay-card"><MalikPaisayPanel c={c} project={site} defaultOpen /></div>
      <div className="card mb mushtarka-card"><MushtarkaPanel key={site.id} c={c} project={site} /></div>

      <div className="card mb"><h3><Icon name="arrowUp" />{L.gaveMoney}</h3>
        <label className="f">{L.worker} / {L.supplier}</label>
        <select className="input" value={wpWorker} onChange={e => setWpWorker(e.target.value)}>
          <option value="">—</option>
          {siteWorkers(state, site.id).map(w => <option key={w.id} value={w.id}>{w.name} ({L[w.type]}) — {L.balance} {fmtRs(workerLedger(state, w.id).balance)}</option>)}
        </select>
        {wpLed && <p className="small">{L.earned}: <b className="num">{fmtRs(wpLed.earned)}</b> · {L.paid}: <b className="num">{fmtRs(wpLed.paid)}</b> · {L.balance}: <b className={'num ' + (wpLed.balance < 0 ? 'neg' : 'pos')}>{fmtRs(wpLed.balance)}</b>
          {wpLed.balance < 0 && <span className="chip chip-red"> {L.advanceGiven}: {fmtRs(-wpLed.balance)}</span>}</p>}
        <div className="grid2">
          <div><label className="f">{L.amount}</label><input className="input num" inputMode="numeric" value={wpAmt} onChange={e => setWpAmt(e.target.value)} /></div>
          <div><label className="f">{L.type}</label><select className="input" value={wpType} onChange={e => setWpType(e.target.value as typeof wpType)}>
            <option value="advance">{L.advance}</option><option value="weekly">{L.weekly}</option>
            <option value="final">{L.final}</option><option value="payment">{L.paid}</option></select></div>
          <div><label className="f">{L.date}</label><input className="input num" type="date" value={wpDate} onChange={e => setWpDate(e.target.value)} /></div>
          <div><label className="f">{L.note}</label><input className="input" value={wpNote} onChange={e => setWpNote(e.target.value)} /></div>
        </div>
        {wp && wpLed && num(wpAmt) > Math.max(0, wpLed.balance) && <p><span className="chip chip-amber"><Icon name="alert" size={15} />{L.warningAdvance}</span></p>}
        <div className="row wrap mt">
          <button className="btn btn-primary" disabled={!wp || !num(wpAmt)} onClick={() => {
            if (isLocked(state, wp!.id, wpDate)) { c.showToast( L.lockedPeriod); return; }
            update(s => s.workerPayments.unshift({ id: uid(), workerId: wp!.id, projectId: site.id, date: wpDate, amount: num(wpAmt), type: wpType, note: wpNote, voided: false }),
              'worker-payment', `${wp!.name} — ${fmtRs(num(wpAmt))} (${wpType})`);
            setWpAmt(''); setWpNote(''); c.success('✓ ' + L.save);
          }}>✓ {L.save}</button>
          {wp && <button className="btn" onClick={() => slip(wp.name, num(wpAmt), wpDate, (wpLed?.balance ?? 0) - num(wpAmt))}><Icon name="file" />{L.printSlip}</button>}
        </div>
        <div className="mt">
          {state.workerPayments.filter(p => p.projectId === site.id && !p.voided).slice(0, 15).map(p => {
            const w = state.workers.find(x => x.id === p.workerId);
            return <div key={p.id} className={'row wrap ' + (p.voided ? 'voided' : '')}>
              <span className="grow"><span className="num">{p.date} · {weekdayName(p.date, state.settings.lang)}</span> · {w?.name} · {p.type} {p.note}</span><b className="num">{fmtRs(p.amount)}</b>
              {p.voided ? <><span className="chip chip-red">{L.void}</span>
                <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() => restoreWithUndo('workerPayments', p.id, `${w?.name} ${fmtRs(p.amount)}`)}>↺ {L.restoreItem}</button></> : <>
                <button className="btn btn-sm" onClick={() => w && slip(w.name, p.amount, p.date, workerLedger(state, w.id).balance)}><Icon name="file" size={19} /></button>
                <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() => voidWithUndo('workerPayments', p.id, `${w?.name} ${fmtRs(p.amount)}`)}>{L.voidIt}</button></>}
            </div>;
          })}
        </div>
      </div>

      <NaapForm {...c} />

      <div className="card mb"><h3><Icon name="box" />{L.addExpense}</h3>
        <div className="grid2">
          <div><label className="f">{L.type}</label><select className="input" value={expCat} onChange={e => setExpCat(e.target.value)}>
            {EXPENSE_CATEGORIES.map(x => <option key={x} value={x}>{catLabel(x, state.settings.lang)}</option>)}</select></div>
          <div><label className="f">{L.amount}</label><input className="input num" inputMode="numeric" value={expAmt} onChange={e => setExpAmt(e.target.value)} /></div>
          <div><label className="f">{L.supplier}</label><select className="input" value={expSupplier} onChange={e => setExpSupplier(e.target.value)}>
            <option value="">—</option>{siteWorkers(state, site.id).filter(w => w.type === 'supplier').map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>
          <div><label className="f">{L.date}</label><input className="input num" type="date" value={expDate} onChange={e => setExpDate(e.target.value)} /></div>
          <div><label className="f">{L.note}</label><input className="input" value={expNote} onChange={e => setExpNote(e.target.value)} /></div>
          <div><label className="f">{L.photo}</label><input className="input" type="file" accept="image/*" onChange={e => readPhoto(e.target.files?.[0], expPhotoRef)} /></div>
        </div>
        <button className="btn btn-primary mt" disabled={!num(expAmt)} onClick={() => {
          update(s => s.expenses.unshift({ id: uid(), projectId: site.id, date: expDate, category: expCat, amount: num(expAmt), supplierId: expSupplier || undefined, note: expNote, voided: false, photo: expPhotoRef.current || undefined }),
            'expense', `${expCat} — ${fmtRs(num(expAmt))}`);
          expPhotoRef.current = ''; setExpAmt(''); setExpNote(''); c.success('✓ ' + L.save);
        }}>✓ {L.save}</button>
        <div className="mt">
          {state.expenses.filter(e => e.projectId === site.id && !e.voided).map(e => (
            <div key={e.id} className={'row wrap ' + (e.voided ? 'voided' : '')}>
              <span className="grow"><span className="num">{e.date} · {weekdayName(e.date, state.settings.lang)}</span> · {catLabel(e.category, state.settings.lang)} {e.note}{e.photo ? ' · ' + L.photo : ''}</span><b className="num">{fmtRs(e.amount)}</b>
              {e.voided ? <><span className="chip chip-red">{L.void}</span>
                <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() => restoreWithUndo('expenses', e.id, `${e.category} ${fmtRs(e.amount)}`)}>↺ {L.restoreItem}</button></> :
                <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() => voidWithUndo('expenses', e.id, `${e.category} ${fmtRs(e.amount)}`)}>{L.voidIt}</button>}
            </div>
          ))}
        </div>
        {siteWorkers(state, site.id).filter(w => w.type === 'supplier').map(w => { const led = workerLedger(state, w.id); return (
          <p key={w.id} className="small">{w.name}: {L.bought} <b className="num">{fmtRs(led.earned)}</b> · {L.paid} <b className="num">{fmtRs(led.paid)}</b> · {L.remaining} <b className="num neg">{fmtRs(led.balance)}</b></p>); })}
      </div>

      <SitePhotos {...c} />
      <div className="grid2">
        <div className="card"><h3><Icon name="plus" />{L.variation}</h3>
          <label className="f">{L.workDesc}</label><input className="input" value={varDesc} onChange={e => setVarDesc(e.target.value)} />
          <label className="f">{L.amount}</label><input className="input num" inputMode="numeric" value={varAmt} onChange={e => setVarAmt(e.target.value)} />
          <button className="btn btn-primary mt" disabled={!varDesc || !num(varAmt)} onClick={() => {
            update(s => s.variations.unshift({ id: uid(), projectId: site.id, date: today(), description: varDesc, amount: num(varAmt), voided: false }),
              'variation', `${varDesc} — ${fmtRs(num(varAmt))}`); setVarDesc(''); setVarAmt('');
          }}>✓ {L.add}</button>
          {state.variations.filter(v => v.projectId === site.id && !v.voided).map(v => (
            <div key={v.id} className={'row wrap mt ' + (v.voided ? 'voided' : '')}><span className="grow"><span className="num">{v.date} · {weekdayName(v.date, state.settings.lang)}</span> · {v.description}</span><b className="num">{fmtRs(v.amount)}</b>
              {v.voided ? <><span className="chip chip-red">{L.void}</span>
                <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() => restoreWithUndo('variations', v.id, v.description)}>↺ {L.restoreItem}</button></>
              : <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() => voidWithUndo('variations', v.id, v.description)}>{L.voidIt}</button>}</div>
          ))}
        </div>
        <div className="card"><h3><Icon name="calendar" />{L.installment}</h3>
          <label className="f">{L.note}</label><input className="input" value={instLabel} onChange={e => setInstLabel(e.target.value)} placeholder="Chhat par / On roof slab" />
          <label className="f">{L.amount}</label><input className="input num" inputMode="numeric" value={instAmt} onChange={e => setInstAmt(e.target.value)} />
          <label className="f">{L.date}</label><input className="input num" type="date" value={instDate} onChange={e => setInstDate(e.target.value)} />
          <button className="btn btn-primary mt" disabled={!instLabel || !num(instAmt)} onClick={() => {
            update(s => s.installments.push({ id: uid(), projectId: site.id, label: instLabel, amount: num(instAmt), dueDate: instDate, paid: false }),
              'installment', `${instLabel} — ${fmtRs(num(instAmt))} — ${instDate}`); setInstLabel(''); setInstAmt('');
          }}>✓ {L.add}</button>
          {state.installments.filter(i => i.projectId === site.id && !i.voided).map(i => (
            <div key={i.id} className="row wrap mt"><span className="grow">{i.label} · <span className="num">{i.dueDate}</span></span><b className="num">{fmtRs(i.amount)}</b>
              {i.paid ? <span className="chip chip-green">✓ {L.paid}</span> : i.dueDate < today() ? <span className="chip chip-red">{L.overdue}</span> : <span className="chip chip-blue">{L.upcoming}</span>}
              {!i.paid && <button className="btn btn-sm" onClick={() => update(s => { s.installments.find(x => x.id === i.id)!.paid = true; }, 'installment-paid', i.label)}>✓</button>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


function VoiceEntry(c: Ctx) {
  const { state, L, update, site } = c;
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<VoiceDraft | null>(null);
  const [listening, setListening] = useState(false);
  const [err, setErr] = useState('');
  const recRef = useRef<{ stop: () => void } | null>(null);
  const people = [
    ...activeOwners(state).filter(o => !site || o.id === site.ownerId).map(o => ({ id: o.id, name: o.name, isOwner: true })),
    ...(site ? siteWorkers(state, site.id) : []).map(w => ({ id: w.id, name: w.name, isOwner: false })),
  ];
  const parse = (txt: string) => {
    const d = parseVoiceEntry(txt, people);
    setDraft(d);
    setErr(d ? '' : (state.settings.lang === 'ur'
      ? 'سمجھ نہیں آیا — نام اور رقم لکھیں، مثلاً: Rashid ko 2000 diye'
      : 'Could not understand — include a name and amount, e.g. "Rashid ko 2000 diye"'));
  };
  const SR = (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown });
  const Recognition = (SR.SpeechRecognition ?? SR.webkitSpeechRecognition) as
    (new () => { lang: string; interimResults: boolean; onresult: ((e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void) | null;
      onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void }) | undefined;
  const listen = () => {
    if (listening) { recRef.current?.stop(); setListening(false); return; }
    if (!Recognition) { setErr(L.voiceNoSupport); return; }
    const rec = new Recognition(); recRef.current = rec;
    rec.lang = 'ur-PK'; rec.interimResults = false;
    rec.onresult = e => { const txt = e.results[0][0].transcript; setText(txt); parse(txt); };
    rec.onerror = () => { setListening(false); setErr(L.voiceNoSupport); };
    rec.onend = () => setListening(false);
    setListening(true); rec.start();
  };
  return (
    <div className="card mb"><h3><Icon name="mic" />{L.voice}</h3>
      <p className="small muted">{L.voiceHint}</p>
      {!Recognition && <p><span className="chip chip-amber"><Icon name="alert" size={15} />{L.voiceNoSupport}</span></p>}
      <div className="row wrap">
        <button className="btn btn-accent" disabled={!Recognition || c.role === 'viewer'} onClick={listen}>
          <Icon name="mic" />{listening ? L.micStop : L.micStart}</button>
        <input className="input grow" dir="auto" value={text} onChange={e => setText(e.target.value)}
          placeholder="Rashid ko 2000 diye" onKeyDown={e => e.key === 'Enter' && parse(text)} />
        <button className="btn btn-primary" disabled={!text.trim()} onClick={() => parse(text)}>✓</button>
      </div>
      {err && <p className="neg" style={{ fontWeight: 700 }}>{err}</p>}
      {draft && (
        <div className="card mt" style={{ borderColor: 'var(--accent)' }}>
          <b>{L.draft}</b>
          <div className="grid2 mt">
            <div><label className="f">{L.name}</label>
              <select className="input" value={draft.personId} onChange={e => {
                const person = people.find(x => x.id === e.target.value)!;
                setDraft({ ...draft, personId: person.id, personName: person.name, isOwner: person.isOwner });
              }}>{people.map(x => <option key={x.id} value={x.id}>{x.name}{x.isOwner ? ` (${L.owner})` : ''}</option>)}</select></div>
            <div><label className="f">{L.amount}</label>
              <input className="input num" inputMode="numeric" value={draft.amount}
                onChange={e => setDraft({ ...draft, amount: num(e.target.value) })} /></div>
            {!draft.isOwner && <div><label className="f">{L.type}</label>
              <select className="input" value={draft.type} onChange={e => setDraft({ ...draft, type: e.target.value as VoiceDraft['type'] })}>
                <option value="advance">{L.advance}</option><option value="weekly">{L.weekly}</option>
                <option value="final">{L.final}</option><option value="payment">{L.paid}</option></select></div>}
          </div>
          <p className="small muted">“{draft.raw}”</p>
          <div className="row wrap">
            <button className="btn btn-primary" disabled={!draft.amount || c.role === 'viewer'} onClick={() => {
              if (!site) { c.showToast(L.empty); return; }
              if (draft.isOwner) {
                const proj = state.projects.find(x => x.ownerId === draft.personId) ?? site;
                update(s2 => s2.ownerPayments.unshift({ id: uid(), projectId: proj.id, ownerId: draft.personId, date: today(), amount: draft.amount, method: 'Cash', note: 'Voice: ' + draft.raw, voided: false }),
                  'voice-payment', `${draft.personName} — ${fmtRs(draft.amount)} (voice)`);
              } else {
                if (isLocked(state, draft.personId, today())) { c.showToast( L.lockedPeriod); return; }
                const w = state.workers.find(x => x.id === draft.personId);
                update(s2 => s2.workerPayments.unshift({ id: uid(), workerId: draft.personId, projectId: w?.projectId ?? site.id, date: today(), amount: draft.amount, type: draft.type, note: 'Voice: ' + draft.raw, voided: false }),
                  'voice-payment', `${draft.personName} — ${fmtRs(draft.amount)} (voice)`);
              }
              setDraft(null); setText(''); c.success('✓ ' + L.save);
            }}>✓ {L.confirmSave}</button>
            <button className="btn" onClick={() => setDraft(null)}>{L.cancel}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function SitePhotos(c: Ctx) {
  const { state, L, update, site } = c;
  const [caption, setCaption] = useState('');
  if (!site) return null;
  const photos = state.sitePhotos.filter(x => x.projectId === site.id);
  return (
    <div className="card mb"><h3><Icon name="camera" />{L.sitePhotos} — {site.name}</h3>
      <div className="row wrap">
        <input className="input grow" placeholder={L.caption} value={caption} onChange={e => setCaption(e.target.value)} />
        <label className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center' }}><Icon name="camera" />{L.add}
          <input type="file" accept="image/*" style={{ display: 'none' }} disabled={c.role === 'viewer'} onChange={e => {
            const f = e.target.files?.[0]; if (!f) return;
            const r = new FileReader();
            r.onload = () => update(s => s.sitePhotos.unshift({ id: uid(), projectId: site.id, date: today(), caption, photo: String(r.result) }),
              'site-photo', `${site.name} — ${caption || L.sitePhotos}`);
            r.readAsDataURL(f); setCaption('');
          }} /></label>
      </div>
      {photos.length > 0
        ? <div className="row wrap mt">{photos.map(x => (
            <figure key={x.id} style={{ margin: 0 }}>
              <img className="thumb" src={x.photo} alt={x.caption || L.sitePhotos} />
              <figcaption className="small muted"><span className="num">{x.date}</span> {x.caption}</figcaption>
            </figure>))}</div>
        : <p className="muted small">{L.empty}</p>}
    </div>
  );
}

function QuotationView(c: Ctx) {
  const { state, L, update } = c;
  const [clientName, setClientName] = useState(''); const [clientPhone, setClientPhone] = useState('');
  const [siteName, setSiteName] = useState(''); const [discount, setDiscount] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<QuotationItem[]>([{ description: '', qty: 1, rate: 0 }]);
  const tot = quotationTotals(items, num(discount));
  const printQuote = (q: { clientName: string; clientPhone: string; siteName: string; items: QuotationItem[]; discount: number; notes: string; date: string }) => {
    const t2 = quotationTotals(q.items, q.discount);
    printHtml(L.quotation, `
      ${safeLogoSrc(state.profile.logo) ? `<img src="${safeLogoSrc(state.profile.logo)}" style="height:72px" />` : ''}
      <h1>${escHtml(signatureName(state))}</h1>
      <p>${escHtml(state.profile.phone)} · ${escHtml(state.profile.address)}</p><p>${escHtml(ownerSignatureLine(state))}</p>
      <h2>${L.quotation}</h2>
      <p>${L.client}: <b>${escHtml(q.clientName)}</b> ${escHtml(q.clientPhone)} · ${L.site}: ${escHtml(q.siteName)} · ${L.date}: ${q.date}</p>
      <table><tr><th>${L.workDesc}</th><th>${L.qty}</th><th>${L.rate}</th><th>${L.total}</th></tr>
      ${t2.lines.map(l => `<tr><td>${escHtml(l.description)}</td><td>${l.qty}</td><td>${fmtRs(l.rate)}</td><td>${fmtRs(l.total)}</td></tr>`).join('')}
      <tr><td colspan="3">${L.subtotal}</td><td>${fmtRs(t2.subtotal)}</td></tr>
      ${t2.discount ? `<tr><td colspan="3">${L.discount}</td><td>-${fmtRs(t2.discount)}</td></tr>` : ''}
      <tr><td colspan="3"><b>${L.total}</b></td><td class="big">${fmtRs(t2.total)}</td></tr></table>
      <p>${escHtml(q.notes)}</p>`);
  };
  return (
    <div>
      <h2 className="section-title"><Icon name="file" size={26} />{L.quotation}</h2>
      <div className="card mb">
        <div className="grid2">
          <div><label className="f">{L.client}</label><input className="input" value={clientName} onChange={e => setClientName(e.target.value)} /></div>
          <div><label className="f">{L.phone}</label><input className="input num" value={clientPhone} onChange={e => setClientPhone(e.target.value)} /></div>
          <div><label className="f">{L.site}</label><input className="input" value={siteName} onChange={e => setSiteName(e.target.value)} /></div>
          <div><label className="f">{L.discount}</label><input className="input num" inputMode="numeric" value={discount} onChange={e => setDiscount(e.target.value)} /></div>
        </div>
        {items.map((it, i) => (
          <div key={i} className="row wrap mt">
            <input className="input grow" placeholder={L.workDesc} value={it.description}
              onChange={e => setItems(items.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} />
            <input className="input num" style={{ maxWidth: 100 }} inputMode="numeric" aria-label={L.qty} value={it.qty}
              onChange={e => setItems(items.map((x, j) => j === i ? { ...x, qty: Number(e.target.value) || 0 } : x))} />
            <input className="input num" style={{ maxWidth: 150 }} inputMode="numeric" aria-label={L.rate} value={it.rate}
              onChange={e => setItems(items.map((x, j) => j === i ? { ...x, rate: num(e.target.value) } : x))} />
            <b className="num">{fmtRs(tot.lines[i]?.total ?? 0)}</b>
            <button className="btn btn-sm" disabled={items.length === 1} onClick={() => setItems(items.filter((_, j) => j !== i))}>✗</button>
          </div>
        ))}
        <button className="btn btn-sm mt" onClick={() => setItems([...items, { description: '', qty: 1, rate: 0 }])}>+ {L.addItem}</button>
        <label className="f">{L.note}</label>
        <textarea className="input" rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
        <p>{L.subtotal}: <b className="num">{fmtRs(tot.subtotal)}</b> · {L.total}: <span className="big-num num">{fmtRs(tot.total)}</span></p>
        <div className="row wrap">
          <button className="btn btn-primary" disabled={!clientName || c.role === 'viewer'} onClick={() => {
            const q = { id: uid(), date: today(), clientName, clientPhone, siteName, items, discount: num(discount), notes, voided: false };
            update(s => s.quotations.unshift(q), 'quotation', `${clientName} — ${fmtRs(tot.total)}`);
            c.success('✓ ' + L.save);
          }}>✓ {L.save}</button>
          <button className="btn" disabled={!clientName} onClick={() => printQuote({ clientName, clientPhone, siteName, items, discount: num(discount), notes, date: today() })}><Icon name="file" />PDF / {L.printSlip}</button>
        </div>
      </div>
      {state.quotations.filter(q => !q.voided).map(q => { const t2 = quotationTotals(q.items, q.discount); return (
        <div key={q.id} className={'card mb row wrap ' + (q.voided ? 'voided' : '')}>
          <div className="grow"><b>{q.clientName}</b> <span className="muted small num">{q.date} · {q.siteName}</span>
            <div className="small">{q.items.map(i => i.description).filter(Boolean).join(' · ')}</div></div>
          <b className="num">{fmtRs(t2.total)}</b>
          <button className="btn btn-sm" onClick={() => printQuote(q)}><Icon name="file" size={19} />PDF</button>
          {!q.voided && <button className="btn btn-sm" disabled={c.role !== 'owner'}
            onClick={() => update(s => { s.quotations.find(x => x.id === q.id)!.voided = true; }, 'quotation-void', q.clientName)}>{L.voidIt}</button>}
          {q.voided && <><span className="chip chip-red">{L.void}</span>
            <button className="btn btn-sm" disabled={c.role !== 'owner'}
              onClick={() => { update(s => { s.quotations.find(x => x.id === q.id)!.voided = false; }, 'quotation-restore', q.clientName); c.showToast('✓ ' + L.restoreItem); }}>↺ {L.restoreItem}</button></>}
        </div>); })}
      {!state.quotations.length && <EmptyState text={L.empty} />}
    </div>
  );
}

function People(c: Ctx) {
  const { state, L, update } = c;
  const [show, setShowRaw] = useState<'' | 'owner' | 'site' | 'worker'>('');
  const setShow = (v: '' | 'owner' | 'site' | 'worker') => { setShowRaw(v); c.setPeopleForm(''); };
  useEffect(() => { if (c.peopleForm) setShowRaw(c.peopleForm); }, [c.peopleForm]);
  const [workerSite, setWorkerSite] = useState('');
  const [showRemovedPeople, setShowRemovedPeople] = useState(false);
  const [peopleSearch, setPeopleSearch] = useState('');
  const [moveTarget, setMoveTarget] = useState<Record<string, string>>({});
  const [name, setName] = useState(''); const [phone, setPhone] = useState('');
  const [wType, setWType] = useState<WorkerType>('mazdoor'); const [rate, setRate] = useState('1000');
  const [dupSeparateOk, setDupSeparateOk] = useState(false);
  const [existingId, setExistingId] = useState('');
  const targetSite = workerSite || c.siteId;
  const existingOptions = show === 'worker' && targetSite ? existingWorkersForSite(state, targetSite) : [];
  const otherSiteMatch = show === 'worker' && !existingId && name.trim() && phone.trim()
    ? existingOptions.find(w => findDuplicateWorker(state, name, phone)?.id === w.id)
    : undefined;
  const pickExisting = (id: string) => {
    setExistingId(id);
    const w = state.workers.find(x => x.id === id);
    if (w) { setName(w.name); setPhone(w.phone); setWType(w.type); setRate(String(w.dailyRate)); setKind(w.kind); setMsgLang(w.lang); setCnic(w.cnic ?? ''); }
  };
  const dupWorker = show === 'worker' && name.trim() ? findLikelyDuplicate(state, { name, phone, projectId: workerSite || c.siteId, type: wType, rate: num(rate) }) : undefined;
  const malikDup = show === 'worker' && name.trim() && (workerSite || c.siteId) ? malikNameMatch(state, workerSite || c.siteId, name, phone) : undefined;
  const dupGroups = duplicateWorkerGroups(state);
  const [address, setAddress] = useState(''); const [msgLang, setMsgLang] = useState<MsgLang>('roman');
  const [kind, setKind] = useState<'daily' | 'contract'>('daily');
  const [contractTotal, setContractTotal] = useState(''); const [contractDesc, setContractDesc] = useState('');
  const [siteOwner, setSiteOwner] = useState(''); const [siteAmount, setSiteAmount] = useState('');
  const [siteContractType, setSiteContractType] = useState<'total'|'daily'>('total'); const [siteDailyRate, setSiteDailyRate] = useState('');
  const [siteStatus, setSiteStatus] = useState<'active' | 'completed'>('active');
  const [cnic, setCnic] = useState(''); const [startDate, setStartDate] = useState(today()); const [notes, setNotes] = useState('');
  const reset = () => { setName(''); setPhone(''); setAddress(''); setCnic(''); setNotes(''); setWorkerSite(''); setDupSeparateOk(false); setExistingId(''); setShow(''); };

  if (c.ledgerPerson) return <Ledger {...c} personId={c.ledgerPerson} back={() => c.setLedgerPerson('')} />;
  return (
    <div>
      <h2 className="section-title"><Icon name="people" size={26} />{L.people}</h2>
      <div className="people-actions mb">
        <button className="btn btn-primary" disabled={c.role === 'viewer'} onClick={() => setShow('owner')}>+ {L.addOwner}</button>
        <button className="btn btn-primary" disabled={c.role === 'viewer'} onClick={() => setShow('site')}>+ {L.addSite}</button>
        <button className="btn btn-accent" disabled={c.role === 'viewer'} onClick={() => setShow('worker')}>+ {L.addWorker}</button>
        <button className={'btn' + (showRemovedPeople ? ' btn-accent' : '')} onClick={() => setShowRemovedPeople(!showRemovedPeople)}>{L.removed} <span className="chip chip-amber">{removedItems(state, c.site?.id).length}</span></button>
      </div>
      {showRemovedPeople && <div className="card mb"><RemovedView {...c} /></div>}
      <input className="input mb" placeholder={L.search} value={peopleSearch} onChange={e => setPeopleSearch(e.target.value)} aria-label={L.search} />
      {show && (
        <div className="card mb"><h3>{show === 'owner' ? L.addOwner : show === 'site' ? L.addSite : L.addWorker}</h3>
          <label className="f">{L.name}</label><input className="input" value={name} onChange={e => setName(e.target.value)} />
          {show !== 'site' && <><label className="f">{L.phone}</label><input className="input num" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="0300-1234567" />
            <label className="f">{L.msgLang}</label><select className="input" value={msgLang} onChange={e => setMsgLang(e.target.value as MsgLang)}>
              <option value="roman">Roman Urdu</option><option value="ur">اردو</option><option value="en">English</option></select></>}
          {show === 'owner' && <><label className="f">{L.address}</label><input className="input" value={address} onChange={e => setAddress(e.target.value)} />
            <label className="f">{L.note}</label><input className="input" value={notes} onChange={e => setNotes(e.target.value)} /></>}
          {show === 'site' && <>
            <label className="f">{L.owner}</label><select className="input" value={siteOwner} onChange={e => setSiteOwner(e.target.value)}>
              <option value="">—</option>{activeOwners(state).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            {!siteOwner && <p className="small muted">{L.ownerAutoHint}</p>}
            <label className="f">{L.contractType}</label><select className="input" value={siteContractType} onChange={e => setSiteContractType(e.target.value as typeof siteContractType)}>
              <option value="total">{L.contractTotalType}</option><option value="daily">{L.contractDailyType}</option></select>
            {siteContractType === 'total'
              ? <><label className="f">{L.contractAmount}</label><input className="input num" inputMode="numeric" value={siteAmount} onChange={e => setSiteAmount(e.target.value)} /></>
              : <><label className="f">{L.ownerDailyRate}</label><input className="input num" inputMode="numeric" value={siteDailyRate} onChange={e => setSiteDailyRate(e.target.value)} /></>}
            <label className="f">{L.status}</label><select className="input" value={siteStatus} onChange={e => setSiteStatus(e.target.value as typeof siteStatus)}>
              <option value="active">{L.active}</option><option value="completed">{L.completed}</option></select>
            <label className="f">{L.startDate}</label><input className="input num" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} />
            <label className="f">{L.note}</label><input className="input" value={notes} onChange={e => setNotes(e.target.value)} /></>}
          {show === 'worker' && <>
            {existingOptions.length > 0 && <><label className="f">{L.existingWorkerPick}</label>
              <select className="input" value={existingId} onChange={e => pickExisting(e.target.value)}>
                <option value="">{L.newWorkerHere}</option>
                {existingOptions.map(w => <option key={w.id} value={w.id}>{w.name} — {state.projects.find(pr => pr.id === w.projectId)?.name} · {L[w.type]}{w.type !== 'supplier' ? ` · ${fmtRs(w.dailyRate)}` : ''}</option>)}
              </select>
              {existingId && <p className="small muted">{L.existingWorkerHint}</p>}</>}
            {otherSiteMatch && !dupWorker && <p><span className="chip chip-blue">{L.otherSiteWorker}: {otherSiteMatch.name} — {state.projects.find(pr => pr.id === otherSiteMatch.projectId)?.name}</span>{' '}
              <button type="button" className="btn btn-sm" onClick={() => pickExisting(otherSiteMatch.id)}>+ {L.add}</button></p>}
            <label className="f">{L.type}</label><select className="input" value={wType} onChange={e => setWType(e.target.value as WorkerType)}>
              <option value="mistri">{L.mistri}</option><option value="mazdoor">{L.mazdoor}</option>
              <option value="helper">{L.helper}</option><option value="supplier">{L.supplier}</option></select>
            {!state.projects.length && <p><span className="chip chip-red">{L.addSiteFirst}</span></p>}
            <label className="f">{L.memberSite}</label><select className="input" value={workerSite || c.siteId} onChange={e => setWorkerSite(e.target.value)}>
              <option value="">{L.pickSiteFirst}</option>
              {state.projects.filter(p => !p.archived).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            {malikDup && <p><span className="chip chip-red">⚠ {L.malikNotWorker}: {malikDup.name}</span></p>}
            {dupWorker && <p><span className="chip chip-red">⚠ {L.duplicateMember}: {dupWorker.name} · <span className="num">{dupWorker.phone}</span> — {state.projects.find(pr => pr.id === dupWorker.projectId)?.name}</span>{' '}
              <button type="button" className="btn btn-sm" onClick={() => { c.setSiteId(dupWorker.projectId); c.setLedgerPerson(dupWorker.id); }}>{L.duplicateOpen}</button>{' '}
              <label className="small"><input type="checkbox" checked={dupSeparateOk} onChange={e => setDupSeparateOk(e.target.checked)} /> {L.duplicateSeparate}</label></p>}
            {wType !== 'supplier' && <><label className="f">{L.type}</label><select className="input" value={kind} onChange={e => setKind(e.target.value as typeof kind)}>
              <option value="daily">{L.dailyWorker}</option><option value="contract">{L.contractWorker}</option></select></>}
            {kind === 'daily' && wType !== 'supplier' && <><label className="f">{L.dailyRate}</label>
              <input className="input num" inputMode="numeric" value={rate} onChange={e => setRate(e.target.value)} /></>}
            <label className="f">CNIC ({L.note})</label><input className="input num" value={cnic} onChange={e => setCnic(e.target.value)} placeholder="35202-1234567-1" />
            {kind === 'contract' && <><label className="f">{L.agreedTotal}</label>
              <input className="input num" inputMode="numeric" value={contractTotal} onChange={e => setContractTotal(e.target.value)} />
              <label className="f">{L.workDesc}</label><input className="input" value={contractDesc} onChange={e => setContractDesc(e.target.value)} /></>}
          </>}
          <div className="row wrap mt">
            <button className="btn btn-primary" disabled={!name.trim() || (show === 'worker' && (!(workerSite || c.siteId) || (!!dupWorker && !dupSeparateOk) || !!malikDup))} onClick={() => {
              if (show === 'owner') update(s => s.owners.push({ id: uid(), name, phone, address, notes, lang: msgLang }), 'add-owner', name);
              else if (show === 'site') { const id = uid(); update(s => { let oid = siteOwner; if (!oid) { oid = uid(); s.owners.push({ id: oid, name: name.trim(), phone: '', address: '', notes: '', lang: 'roman' }); } s.projects.push({ id, name: name.trim(), ownerId: oid, contractAmount: siteContractType === 'total' ? num(siteAmount) : 0, contractType: siteContractType, ownerDailyRate: siteContractType === 'daily' ? num(siteDailyRate) : undefined, startDate, status: siteStatus, notes }); }, 'add-site', name); c.setSiteId(id); }
              else if (existingId) update(s => {
                addWorkerToSite(s, existingId, workerSite || c.siteId, { rate: num(rate), type: wType, kind, contractTotal: num(contractTotal), contractDesc });
              }, 'add-worker-other-site', `${name} (${wType})`);
              else update(s => {
                const id = uid();
                s.workers.push({ id, personId: id, name, phone, type: wType, projectId: workerSite || c.siteId, kind: wType === 'supplier' ? 'daily' : kind, dailyRate: num(rate), contractTotal: num(contractTotal), contractDesc, cnic: cnic || undefined, lang: msgLang, duplicateOk: dupSeparateOk || undefined });
                if (dupSeparateOk && dupWorker) { const ex = s.workers.find(x => x.id === dupWorker.id); if (ex) ex.duplicateOk = true; }
                if (kind === 'daily' && wType !== 'supplier') s.rateHistory.push({ id: uid(), workerId: id, rate: num(rate), effectiveFrom: today() });
              }, 'add-worker', `${name} (${wType})`);
              reset(); c.success('✓ ' + L.save);
            }}>✓ {L.save}</button>
            <button className="btn" onClick={reset}>{L.cancel}</button>
            {!name.trim() && <span className="chip chip-red">{L.nameRequired}</span>}
          </div>
        </div>
      )}
      
      {dupGroups.length > 0 && <div className="card mb" style={{ borderColor: 'var(--danger)' }}>
        <p><span className="chip chip-red">⚠ {L.duplicateMember} ({dupGroups.reduce((n, g) => n + g.length - 1, 0)})</span></p>
        {dupGroups.map(g => <p key={g[0].id} className="small">{g[0].name} · <span className="num">{g[0].phone}</span> — {g.length}×</p>)}
        <button className="btn btn-primary" disabled={c.role !== 'owner'} onClick={() => {
          let n = 0; update(s2 => { n = mergeAllDuplicateWorkers(s2); }, 'duplicate-merge', `${dupGroups.length} group`);
          c.showToast('✓ ' + L.duplicateMerged + ': ' + n);
        }}>{L.duplicateMerged}</button>
      </div>}
      <h3>{L.owner}{c.site ? ` — ${c.site.name}` : ''}</h3>
      {activeOwners(state).filter(o => !c.site || o.id === c.site.ownerId).map(o => {
        const tot = state.projects.filter(p => p.ownerId === o.id && (!c.site || p.id === c.site.id)).map(p => projectTotals(state, p));
        return <div key={o.id} className="card mb person-card"><Avatar name={o.name} />
          <div className="grow person-main"><b className="person-name" title={o.name}>{o.name}</b><div className="small muted num person-phone">{o.phone || L.noNumber}</div>
            <div className="small muted">{L.totalContract}: <b className="num">{fmtRs(sum(tot.map(x => x.contractTotal)))}</b></div>
            <div className="person-pay">
              <div className="pay-box pay-box-paid"><div className="pay-label">{L.received}</div><div className="pay-amt num">{fmtRs(sum(tot.map(x => x.received)))}</div></div>
              <div className="pay-box pay-box-due"><div className="pay-label">{L.baqayaLena}</div><div className="pay-amt num">{tot.length === 1 ? remainingText(L, tot[0]) : fmtRs(sum(tot.map(x => x.remaining)))}</div></div>
            </div></div>
          <span className="row wrap person-actions"><button className="btn btn-sm ledger-btn" onClick={() => c.setLedgerPerson(o.id)}>{L.ledger}</button>
          {c.role === 'owner' && <button className="btn btn-sm" onClick={() => removePerson(c, o.id, o.name, sum(tot.map(x => x.remaining)))}>✕ {L.removePerson}</button>}</span></div>;
      })}
      <h3>{L.worker} / {L.supplier}{c.site ? ` — ${c.site.name}` : ''} <span className="chip chip-blue">{L.siteMembersCount}: {c.site ? siteWorkers(state, c.site.id).length : 0}</span>
</h3>
      {activeWorkers(state).filter(w => !!c.site && w.projectId === c.site.id && matchesSearch(w.name + ' ' + w.phone, peopleSearch)).map(w => { const led = workerLedger(state, w.id); return (
        <div key={w.id} className="card mb person-card"><Avatar name={w.name} />
          <div className="grow person-main"><b className="person-name" title={w.name}>{w.name}</b> <span className="chip">{L[w.type]}</span>
            {w.kind === 'contract' && <span className="chip chip-blue">{L.contractWorker}</span>}
            {isMalikWorker(state, w) && <span className="chip chip-red">⚠ {L.malikNotWorker}</span>}
            {otherSiteNames(state, w).length > 0 && <span className="chip chip-blue">{L.alsoInSite}: {otherSiteNames(state, w).join(', ')}</span>}
            {!w.phone && <span className="chip chip-amber"><Icon name="alert" size={15} />{L.noNumber}</span>}
            <div className="small muted person-sub">{w.kind === 'contract' ? `${L.agreedTotal}: ${fmtRs(w.contractTotal ?? 0)}` : w.type !== 'supplier' ? `${L.dailyRate}: ${fmtRs(w.dailyRate)}` : ''} · {state.projects.find(p => p.id === w.projectId)?.name}</div>
            <div className="person-pay">
              <div className="pay-box pay-box-paid"><div className="pay-label">{L.diya}</div><div className="pay-amt num">{fmtRs(led.paid)}</div></div>
              {led.balance < 0
                ? <div className="pay-box pay-box-advance"><div className="pay-label">{L.advanceGiven}</div><div className="pay-amt num">{fmtRs(-led.balance)}</div></div>
                : <div className="pay-box pay-box-due"><div className="pay-label">{L.baqaya}</div><div className="pay-amt num">{fmtRs(led.balance)}</div></div>}
            </div>
            <div className="small muted mt">{w.kind === 'daily' && w.type !== 'supplier' && <>{L.kulDihaadiyan}: <b className="num">{fmtDihaadi(led.dihaadi)}</b>{led.overtimeHours > 0 && <> (+{led.overtimeHours} {L.otHours})</>} · </>}
              {w.type === 'supplier' ? L.bought : L.kulKamai}: <b className="num">{fmtRs(led.earned)}</b></div></div>
          <span className="row wrap person-actions"><button className="btn btn-sm ledger-btn" onClick={() => c.setLedgerPerson(w.id)}>{L.ledger}</button>
          {c.role === 'owner' && <button className="btn btn-sm" onClick={() => removePerson(c, w.id, w.name, led.balance)}>✕ {L.removePerson}</button>}
          {c.role !== 'viewer' && state.projects.length > 1 && <span className="row wrap">
            <select className="input" style={{ maxWidth: 190 }} value={moveTarget[w.id] ?? ''} onChange={e => setMoveTarget(m => ({ ...m, [w.id]: e.target.value }))}>
              <option value="">{L.moveToSite}</option>
              {state.projects.filter(pr => !pr.archived && pr.id !== w.projectId).map(pr => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
            </select>
            <button className="btn btn-sm" disabled={!moveTarget[w.id]} onClick={() => {
              const target = moveTarget[w.id];
              update(s2 => { moveWorkerToSite(s2, w.id, target); }, 'move-worker-site', `${w.name} → ${state.projects.find(pr => pr.id === target)?.name ?? ''}`);
              c.setSiteId(target); c.showToast('✓ ' + L.movedToSite);
            }}>→ {L.moveToSite}</button></span>}</span></div>); })}
      {!activeOwners(state).length && !activeWorkers(state).length && <div className="card muted">{L.empty}</div>}
    </div>
  );
}

function Ledger(c: Ctx & { personId: string; back: () => void }) {
  const { state, L, update, personId } = c;
  const [editId, setEditId] = useState<string | null>(null);
  const [newRate, setNewRate] = useState(''); const [rateFrom, setRateFrom] = useState(today());
  const [closeFrom, setCloseFrom] = useState(today().slice(0, 8) + '01'); const [closeTo, setCloseTo] = useState(today());
  const [showPay, setShowPay] = useState(false);
  const [showBackfill, setShowBackfill] = useState(false);
  const [payAmt, setPayAmt] = useState(''); const [payType, setPayType] = useState<'advance' | 'weekly' | 'final' | 'payment'>('weekly');
  const [payDate, setPayDate] = useState(today()); const [payMethod, setPayMethod] = useState('Cash'); const [payNote, setPayNote] = useState('');
  const owner = state.owners.find(o => o.id === personId);
  const w = state.workers.find(x => x.id === personId);
  const msg = buildMessage(state, personId, today());
  /** Remove a wrongly-marked attendance from the ledger (void, never hard-delete) with 8s Undo. */
  const voidAttendanceLedger = (aId: string, label: string) => {
    if (!confirm(L.removeAtt + '?')) return;
    update(s => { s.attendance.find(a => a.id === aId)!.voided = true; }, 'attendance-void', label);
    c.showToast('✓ ' + L.void, () => update(s => { s.attendance.find(a => a.id === aId)!.voided = false; }, 'attendance-void-undo', label));
  };
  /** Remove a payment/expense row from the ledger table (void, never hard-delete) with 8s Undo. Owner only. */
  const voidPaymentLedger = (collection: 'workerPayments' | 'ownerPayments' | 'expenses', pId: string, label: string) => {
    if (!confirm(L.voidIt + '?')) return;
    update(s => { (s[collection].find(x => x.id === pId) as { voided: boolean }).voided = true; }, 'void', label);
    c.showToast('✓ ' + L.void, () => update(s => { (s[collection].find(x => x.id === pId) as { voided: boolean }).voided = false; }, 'void-undo', label));
  };
  /** Excel (CSV) download of exactly this person's ledger table. */
  const ledgerCsv = () => {
    const t = buildLedgerRows(state, personId);
    const name = ((owner ?? w)?.name ?? 'ledger').replace(/[^\w\-]+/g, '-');
    const rows: (string | number)[][] = [[L.date, L.colDetail, L.chutiWajah, L.badli, L.colRate, L.colEarned, L.colPaid, L.colBalance, L.void]];
    for (const r of t.rows) rows.push([r.date, r.label + (r.detail ? ' ' + r.detail : ''), r.absentReason ?? '', r.substituteName ?? '', r.rate ?? '', r.voided ? 0 : r.earned, r.voided ? 0 : r.paid, r.balance, r.voided ? 'VOID' : '']);
    rows.push([L.total, `${L.kulDihaadiyan}: ${fmtDihaadi(t.dihaadi)}`, '', '', '', t.earned, t.paid, t.balance, '']);
    download(`ledger-${name}-${today()}.csv`, '﻿' + toCsv(rows), 'text/csv;charset=utf-8');
  };
  const statement = () => {
    if (!msg) return;
    let rows = '';
    if (w) {
      rows = state.attendance.filter(a => a.workerId === w.id && !a.voided).sort((a, b) => a.date.localeCompare(b.date))
        .map(a => `<tr><td>${a.date} · ${weekdayName(a.date, state.settings.lang)}</td><td>${a.status}${a.substituteName ? ` (${L.badli}: ${escHtml(a.substituteName)})` : ''}${a.voided ? ' (VOID)' : ''}</td><td>${fmtRs(a.rateUsed)}</td><td>${a.voided ? '—' : fmtRs(a.amount)}</td></tr>`).join('')
        + state.workerPayments.filter(p => p.workerId === w.id && !p.voided).map(p => `<tr><td>${p.date} · ${weekdayName(p.date, state.settings.lang)}</td><td>${p.type}${p.voided ? ' (VOID)' : ''}</td><td></td><td>-${fmtRs(p.amount)}</td></tr>`).join('');
    } else if (owner) {
      rows = state.ownerPayments.filter(p => p.ownerId === owner.id && !p.voided).map(p => `<tr><td>${p.date} · ${weekdayName(p.date, state.settings.lang)}</td><td>${p.method}${p.voided ? ' (VOID)' : ''}</td><td></td><td>${fmtRs(p.amount)}</td></tr>`).join('');
    }
    printHtml(L.statement, `<h1>${escHtml(signatureName(state))}</h1><p>${escHtml(ownerSignatureLine(state))}</p><h2>${escHtml(msg.name)} — ${L.statement}</h2>
      <table>${rows}</table><pre style="white-space:pre-wrap;font-family:inherit">${escHtml(msg.text)}</pre>`);
  };
  return (
    <div>
      <div className="row wrap mb"><button className="btn btn-sm" onClick={c.back}>← {L.people}</button>
        {c.role === 'owner' && (owner || w) && !(owner ?? w)?.archived && (
          <button className="btn btn-sm" onClick={() => removePerson(c, personId, (owner ?? w)!.name,
            w ? workerLedger(state, w.id).balance : sum(state.projects.filter(p => p.ownerId === owner!.id).map(p => projectTotals(state, p).remaining)),
            () => c.back())}>✕ {L.removePerson}</button>)}
        {(owner ?? w)?.archived && <span className="chip chip-red">{L.removePerson}</span>}
      </div>
      <div className="card mb">
        <div className="row wrap"><Avatar name={(owner ?? w)?.name ?? ''} />
          <div className="grow"><h2>{(owner ?? w)?.name}</h2><div className="muted num small">{(owner ?? w)?.phone || L.noNumber}</div></div></div>
        {w && (() => { const led = workerLedger(state, w.id); return <>
          {w.kind === 'daily' && w.type !== 'supplier' && (
            <div className="dihaadi-strip mt">
              <span>{L.kulDihaadiyan}: <b className="num">{fmtDihaadi(led.dihaadi)}</b>{led.overtimeHours > 0 && <span className="small"> (+{led.overtimeHours} {L.otHours})</span>}</span>
              <span>{L.kulRaqam}: <b className="num">{fmtRs(led.earned)}</b></span>
            </div>
          )}
          <div className="pay-boxes mt">
            <div className="pay-box pay-box-paid"><div className="pay-label">{L.kulDiya}</div><div className="pay-amt num">{fmtRs(led.paid)}</div></div>
            {led.balance < 0
              ? <div className="pay-box pay-box-advance"><div className="pay-label">{L.advanceGiven}</div><div className="pay-amt num">{fmtRs(-led.balance)}</div></div>
              : <div className="pay-box pay-box-due"><div className="pay-label">{L.baqayaDena}</div><div className="pay-amt num">{fmtRs(led.balance)}</div></div>}
          </div>
          <p className="kamai-line">{w.type === 'supplier' ? L.bought : L.kulKamai}: <b className="num">{fmtRs(led.earned)}</b></p>
          <p className="small">{L.full}: {led.fullDays} · {L.half}: {led.halfDays} · {L.absent}: {led.absentDays} · {L.otHours}: {buildLedgerRows(state, w.id).overtimeHours}
            {w.kind === 'daily' && w.type !== 'supplier' && <> · {L.dailyRate}: <b className="num">{fmtRs(w.dailyRate)}</b></>}
            {w.kind === 'contract' && <> · {w.contractDesc}</>}</p>
          {c.role !== 'viewer' && !showPay && (
            <button className="btn btn-accent btn-pay mt" onClick={() => setShowPay(true)}>+ {L.paisaDein}</button>
          )}
          {c.role !== 'viewer' && w.kind === 'daily' && w.type !== 'supplier' && !showBackfill && (
            <button className="btn btn-primary mt" onClick={() => setShowBackfill(true)}><Icon name="check" />{L.backfill}</button>
          )}
          {showBackfill && <BackfillPanel c={c} initialWorkerId={w.id} onDone={() => setShowBackfill(false)} />}
          {c.role !== 'viewer' && showPay && (
            <div className="mt">
              <div className="grid2">
                <div><label className="f">{L.amount}</label><input className="input num" inputMode="numeric" autoFocus value={payAmt} onChange={e => setPayAmt(e.target.value)} /></div>
                <div><label className="f">{L.type}</label><select className="input" value={payType} onChange={e => setPayType(e.target.value as typeof payType)}>
                  <option value="advance">{L.advance}</option><option value="weekly">{L.weekly}</option>
                  <option value="final">{L.final}</option><option value="payment">{L.paid}</option></select></div>
                <div><label className="f">{L.date}</label><input className="input num" type="date" value={payDate} onChange={e => setPayDate(e.target.value)} /></div>
                <div><label className="f">{L.method}</label><select className="input" value={payMethod} onChange={e => setPayMethod(e.target.value)}>
                  {['Cash', 'Bank', 'Easypaisa', 'JazzCash'].map(m => <option key={m}>{m}</option>)}</select></div>
                <div><label className="f">{L.note}</label><input className="input" value={payNote} onChange={e => setPayNote(e.target.value)} /></div>
              </div>
              {num(payAmt) > Math.max(0, led.balance) && <p><span className="chip chip-amber"><Icon name="alert" size={15} />{L.warningAdvance}</span></p>}
              <div className="row wrap mt">
                <button className="btn btn-primary" disabled={!num(payAmt)} onClick={() => {
                  if (isLocked(state, w.id, payDate)) { c.showToast(L.lockedPeriod); return; }
                  update(s => s.workerPayments.unshift({ id: uid(), workerId: w.id, projectId: w.projectId, date: payDate, amount: num(payAmt), type: payType, method: payMethod, note: payNote, voided: false }),
                    'worker-payment', `${w.name} — ${fmtRs(num(payAmt))} (${payType}, ${payMethod})`);
                  setPayAmt(''); setPayNote(''); setShowPay(false); c.success('✓ ' + L.save);
                }}>✓ {L.save}</button>
                <button className="btn" onClick={() => setShowPay(false)}>{L.cancel}</button>
              </div>
            </div>
          )}
        </>; })()}
        {owner && (() => { const tot = state.projects.filter(p => p.ownerId === owner.id).map(p => projectTotals(state, p)); return <>
          <div className="pay-boxes mt">
            <div className="pay-box pay-box-paid"><div className="pay-label">{L.received}</div><div className="pay-amt num">{fmtRs(sum(tot.map(x => x.received)))}</div></div>
            <div className="pay-box pay-box-due"><div className="pay-label">{L.baqayaLena}</div><div className="pay-amt num">{tot.length === 1 ? remainingText(L, tot[0]) : fmtRs(sum(tot.map(x => x.remaining)))}</div></div>
          </div>
          <p className="kamai-line">{L.totalContract}: <b className="num">{fmtRs(sum(tot.map(x => x.contractTotal)))}</b></p>
          {state.projects.filter(p => p.ownerId === owner.id).map(p => { const pt = projectTotals(state, p); return (
            <p key={p.id} className="small">{p.name}: {L.totalContract} <b className="num">{fmtRs(pt.contractTotal)}</b> · {L.received} <b className="num pos">{fmtRs(pt.received)}</b> · {L.baqayaLena} <b className="num neg">{remainingText(L, pt)}</b></p>); })}
        </>; })()}
        <div className="row wrap mt">
          {msg?.phone && <a className="btn btn-primary" style={{ textDecoration: 'none' }} target="_blank" rel="noreferrer" href={waLink(msg.phone, msg.text)}><Icon name="chat" />WhatsApp {L.statement}</a>}
          <button className="btn" onClick={statement}><Icon name="file" />PDF / {L.printSlip}</button>
        </div>
        {msg && <div className="msg-preview mt">{msg.text}</div>}
      </div>

      {(owner || w) && c.role !== 'viewer' && (
        <div className="card mb"><h3><Icon name="edit" />{L.name} / {L.phone} / {L.msgLang}</h3>
          <div className="grid2">
            <div><label className="f">{L.name}</label><input className="input" defaultValue={(owner ?? w)!.name} key={'n'+personId}
              onBlur={e => { const v = e.target.value.trim(); if (v && v !== (owner ?? w)!.name) update(s2 => { const t2 = s2.owners.find(x => x.id === personId) ?? s2.workers.find(x => x.id === personId); if (t2) t2.name = v; }, 'edit-person', v); }} /></div>
            <div><label className="f">{L.phone}</label><input className="input num" inputMode="tel" defaultValue={(owner ?? w)!.phone} key={'p'+personId}
              onBlur={e => { if (e.target.value !== (owner ?? w)!.phone) update(s2 => { const t2 = s2.owners.find(x => x.id === personId) ?? s2.workers.find(x => x.id === personId); if (t2) t2.phone = e.target.value; }, 'edit-person', (owner ?? w)!.name + ' phone'); }} /></div>
            <div><label className="f">{L.msgLang}</label><select className="input" value={(owner ?? w)!.lang}
              onChange={e => update(s2 => { const t2 = s2.owners.find(x => x.id === personId) ?? s2.workers.find(x => x.id === personId); if (t2) t2.lang = e.target.value as MsgLang; }, 'edit-person', (owner ?? w)!.name + ' lang')}>
              <option value="roman">Roman Urdu</option><option value="ur">اردو</option><option value="en">English</option></select></div>
            {w && <div><label className="f">CNIC</label><input className="input num" defaultValue={w.cnic ?? ''} key={'c'+personId}
              onBlur={e => update(s2 => { const t2 = s2.workers.find(x => x.id === personId); if (t2) t2.cnic = e.target.value || undefined; }, 'edit-person', w.name + ' CNIC')} /></div>}
            {owner && <div><label className="f">{L.address}</label><input className="input" defaultValue={owner.address} key={'a'+personId}
              onBlur={e => update(s2 => { const t2 = s2.owners.find(x => x.id === personId); if (t2) t2.address = e.target.value; }, 'edit-person', owner.name + ' address')} /></div>}
          </div>
          {w?.cnic && <p className="small muted num">CNIC: {w.cnic}</p>}
          {owner?.notes && <p className="small muted">{owner.notes}</p>}
        </div>
      )}

      {w && w.kind === 'daily' && w.type !== 'supplier' && (
        <div className="card mb"><h3>{L.rateChange}</h3>
          <p className="small muted">{state.rateHistory.filter(r => r.workerId === w.id).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
            .map(r => `${r.effectiveFrom}: ${fmtRs(r.rate)}`).join(' · ') || fmtRs(w.dailyRate)}</p>
          <div className="grid2">
            <div><label className="f">{L.newRate}</label><input className="input num" inputMode="numeric" value={newRate} onChange={e => setNewRate(e.target.value)} /></div>
            <div><label className="f">{L.fromDate}</label><input className="input num" type="date" value={rateFrom} onChange={e => setRateFrom(e.target.value)} /></div>
          </div>
          <div className="row wrap mt">
            <button className="btn btn-primary" disabled={!num(newRate) || c.role !== 'owner'} onClick={() => {
              update(s => { s.rateHistory.push({ id: uid(), workerId: w.id, rate: num(newRate), effectiveFrom: today() }); s.workers.find(x => x.id === w.id)!.dailyRate = num(newRate); },
                'rate-change', `${w.name} ${L.fromToday}`, fmtRs(w.dailyRate), fmtRs(num(newRate))); setNewRate(''); c.showToast('✓');
            }}>{L.fromToday}</button>
            <button className="btn" disabled={!num(newRate) || !rateFrom || c.role !== 'owner'} onClick={() => {
              update(s => { s.rateHistory.push({ id: uid(), workerId: w.id, rate: num(newRate), effectiveFrom: rateFrom }); if (rateFrom <= today()) s.workers.find(x => x.id === w.id)!.dailyRate = num(newRate); },
                'rate-change', `${w.name} ${L.fromDate} ${rateFrom}`, fmtRs(w.dailyRate), fmtRs(num(newRate))); setNewRate(''); c.showToast('✓');
            }}>{L.fromDate}</button>
          </div>
        </div>
      )}

      {w && (
        <div className="card mb"><h3><Icon name="lock" />{L.closePeriod}</h3>
          <div className="grid2">
            <div><label className="f">{L.date} ←</label><input className="input num" type="date" value={closeFrom} onChange={e => setCloseFrom(e.target.value)} /></div>
            <div><label className="f">{L.date} →</label><input className="input num" type="date" value={closeTo} onChange={e => setCloseTo(e.target.value)} /></div>
          </div>
          <button className="btn btn-accent mt" disabled={c.role !== 'owner'} onClick={() => update(s => s.settlements.push({ id: uid(), workerId: w.id, from: closeFrom, to: closeTo, closedAt: new Date().toISOString(), unlocked: false }),
            'settlement-close', `${w.name} ${closeFrom} → ${closeTo}`)}><Icon name="lock" />{L.closePeriod}</button>
          {state.settlements.filter(s => s.workerId === w.id).map(s => (
            <div key={s.id} className="row wrap mt"><span className="grow num">{s.from} → {s.to}</span>
              {s.unlocked ? <span className="chip chip-amber">{L.unlock} ✓</span> : <>
                <span className="chip chip-red"><Icon name="lock" size={15} /></span>
                <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() => update(x => { x.settlements.find(y => y.id === s.id)!.unlocked = true; }, 'settlement-unlock', `${w.name} ${s.from} → ${s.to}`)}>{L.unlock}</button></>}
            </div>
          ))}
        </div>
      )}

      <div className="card"><div className="row wrap"><h3 className="grow">{L.ledger}</h3>
        <button className="btn btn-sm" onClick={ledgerCsv}><Icon name="download" />{L.ledgerCsv}</button></div>
        {(() => { const t = buildLedgerRows(state, personId);
          const removeFor = (r: (typeof t.rows)[number]) => {
            if (r.voided) {
              const coll2 = r.kind === 'attendance' ? 'attendance' : r.kind === 'ownerPayment' ? 'ownerPayments' : r.kind === 'expense' ? 'expenses' : r.kind === 'naap' ? 'naapEntries' : 'workerPayments';
              return <span className="row wrap"><span className="chip chip-red">{L.void}</span>
                <button className="btn btn-sm" disabled={c.role === 'viewer' || (r.kind !== 'attendance' && c.role !== 'owner')}
                  onClick={() => { update(s2 => { ((s2 as unknown as Record<string, { id: string; voided?: boolean }[]>)[coll2].find(x => x.id === r.id)!).voided = false; },
                    r.kind === 'attendance' ? 'attendance-void-undo' : 'void-undo', `${(owner ?? w)?.name} — ${r.date}`); c.showToast('✓ ' + L.restoreItem); }}>↺ {L.restoreItem}</button></span>;
            }
            if (c.role === 'viewer') return <span className="muted small">—</span>;
            if (r.kind === 'attendance') return <span className="row wrap">
              <button className="btn btn-sm" onClick={() => setEditId(r.id)}>✎ {L.editAtt}</button>
              <button className="btn btn-sm" onClick={() => voidAttendanceLedger(r.id, `${(owner ?? w)?.name} — ${r.date}`)}>✕ {L.colRemove}</button></span>;
            const coll = r.kind === 'ownerPayment' ? 'ownerPayments' : r.kind === 'expense' ? 'expenses' : 'workerPayments';
            return <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() => voidPaymentLedger(coll, r.id, `${(owner ?? w)?.name} — ${r.date}`)}>✕ {L.colRemove}</button>;
          };
          const editRec = editId ? state.attendance.find(a => a.id === editId) : undefined;
          const editWorker = editRec ? state.workers.find(x => x.id === editRec.workerId) : undefined;
          if (editRec && editWorker) return <AttendanceEditPanel c={c} rec={editRec} worker={editWorker} onDone={() => setEditId(null)} />;
          return t.rows.length ? (
            <div className="table-wrap"><table className="ledger-table"><thead><tr>
              <th>{L.date}</th><th>{L.colDetail}</th><th>{L.colRate}</th><th>{L.colEarned}</th><th>{L.colPaid}</th><th>{L.colBalance}</th><th>{L.colRemove}</th>
            </tr></thead><tbody>
              {[...t.rows].filter(r => !r.voided).reverse().map(r => (
                <tr key={r.id} className={r.voided ? 'voided' : ''}>
                  <td className="num">{r.date}<div className="small muted">{weekdayName(r.date, state.settings.lang)}</div></td>
                  <td>{r.kind === 'attendance' ? <span className="chip">{L[r.label as 'full' | 'half' | 'absent' | 'overtime' | 'fraction']}</span> : <b>{r.label}</b>}
                    {r.substituteName && <div className="mt"><span className="chip chip-amber">{L.badli}: {r.substituteName}</span></div>}
                    {r.absentReason && <div className="mt"><span className="chip chip-red">{L.wajah}: {r.absentReason}</span></div>}
                    {r.detail && <div className="small muted">{r.detail}</div>}</td>
                  <td className="num">{r.rate != null ? fmtRs(r.rate) : '—'}</td>
                  <td className="num">{r.earned ? fmtRs(r.earned) : r.voided && r.amount && r.kind !== 'payment' ? <s>{fmtRs(r.amount)}</s> : '—'}</td>
                  <td className="num">{r.paid ? fmtRs(r.paid) : r.voided && r.amount && r.kind === 'payment' ? <s>{fmtRs(r.amount)}</s> : '—'}</td>
                  <td className="num"><b>{fmtRs(r.balance)}</b></td>
                  <td>{removeFor(r)}</td>
                </tr>
              ))}
              <tr><td colSpan={3}><b>{L.total}</b></td><td className="num"><b>{fmtRs(t.earned)}</b></td><td className="num"><b>{fmtRs(t.paid)}</b></td><td className="num"><b>{fmtRs(t.balance)}</b></td><td /></tr>
            </tbody></table></div>
          ) : <p className="muted">{L.empty}</p>;
        })()}
      </div>
    </div>
  );
}

interface QueueItem { personId: string; name: string; phone: string; text: string; status: 'pending' | 'sent' | 'skipped' | 'copied' | 'sms' }
function SendQueue(c: Ctx) {
  const { state, L, update } = c; const site = c.site;
  const [mode, setMode] = useState<'today' | 'monthly' | 'due' | 'manual' | 'reminders'>('today');
  const [scheduleAt, setScheduleAt] = useState('');
  const [apiBusy, setApiBusy] = useState(false);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const allPeople = [...activeOwners(state).filter(o => !!site && o.id === site.ownerId).map(o => o.id), ...(site ? siteWorkers(state, site.id) : []).map(w => w.id)];
  const generate = () => {
    const td = today(); let ids: string[] = [];
    if (mode === 'today') {
      const set = new Set<string>();
      state.attendance.filter(a => a.date === td && !a.voided && (!site || a.projectId === site.id)).forEach(a => set.add(a.workerId));
      state.workerPayments.filter(p => p.date === td && !p.voided && (!site || p.projectId === site.id)).forEach(p => set.add(p.workerId));
      state.ownerPayments.filter(p => p.date === td && !p.voided && (!site || p.projectId === site.id)).forEach(p => set.add(p.ownerId));
      state.expenses.filter(e => e.date === td && !e.voided && e.supplierId && (!site || e.projectId === site.id)).forEach(e => set.add(e.supplierId!));
      ids = [...set];
    } else if (mode === 'reminders') ids = dueReminders(state, td).ownerIds;
    else if (mode === 'monthly') ids = allPeople;
    else if (mode === 'due') ids = allPeople.filter(id => {
      const o = state.owners.find(x => x.id === id);
      if (o) return sum(state.projects.filter(p => p.ownerId === o.id).map(p => projectTotals(state, p).remaining)) > 0;
      return workerLedger(state, id).balance !== 0;
    });
    else ids = allPeople.filter(id => picked[id]);
    setQueue(ids.map(id => {
      const m = buildMessage(state, id, td)!;
      let text = m.text;
      if (mode === 'reminders') {
        const lines = dueReminders(state, td).installments
          .filter(i => state.projects.find(pr => pr.id === i.projectId)?.ownerId === id)
          .map(i => `${i.label}: ${fmtRs(i.amount)} (${i.dueDate})`);
        if (lines.length) text += '\n' + lines.join('\n');
      }
      return { personId: id, name: m.name, phone: m.phone, text, status: 'pending' as const };
    }).filter(Boolean));
  };
  const qp = queueProgress(queue); const done = qp.done;
  const mark = (i: number, status: QueueItem['status']) => {
    const q = queue[i];
    setQueue(queue.map((x, j) => j === i ? { ...x, status } : x));
    update(s => {
      s.messageLog.unshift({ id: uid(), personId: q.personId, personName: q.name, phone: q.phone, text: q.text, status: status === 'pending' ? 'skipped' : status, at: new Date().toISOString() });
      if (status === 'sent' && s.owners.some(o => o.id === q.personId)) {
        s.ownerReminderLast = { ...(s.ownerReminderLast ?? {}), [q.personId]: new Date().toISOString() };
      }
    }, 'message', `${q.name} — ${status}`);
  };
  return (
    <div>
      <h2 className="section-title"><Icon name="chat" size={26} />{L.sendAll}{site ? ` — ${site.name}` : ''}</h2>
      <p className="small muted send-intro">WhatsApp wa.me — har shakhs ko sirf us ka apna hisaab. / Each person gets only their own account.</p>
      <div className="row wrap mb">
        {([['today', L.todayEntries], ['monthly', L.monthlyAll], ['due', L.onlyDue], ['reminders', L.reminders], ['manual', L.manualPick]] as const).map(([m, label]) => (
          <button key={m} className={'btn btn-sm' + (mode === m ? ' btn-primary' : '')} onClick={() => setMode(m)}>{label}</button>
        ))}
      </div>
      {mode === 'manual' && <div className="card mb">
        {allPeople.map(id => { const p = state.owners.find(o => o.id === id) ?? state.workers.find(w => w.id === id); return (
          <label key={id} className="row" style={{ minHeight: 48 }}>
            <input type="checkbox" style={{ width: 26, height: 26 }} checked={!!picked[id]} onChange={e => setPicked({ ...picked, [id]: e.target.checked })} />
            {p?.name}</label>); })}
      </div>}
      <div className="row wrap mb">
        <button className="btn btn-accent" onClick={generate}><Icon name="chat" />{L.sendAll}</button>
        <span className="chip">{state.settings.whatsappMode === 'B' ? L.modeB : L.modeA}</span>
      </div>
      {state.scheduledMessages.filter(x => x.status === 'scheduled').length > 0 && (
        <div className="card mb"><h3><Icon name="calendar" />{L.scheduled}</h3>
          {state.scheduledMessages.filter(x => x.status === 'scheduled').map(x => (
            <div key={x.id} className="row wrap mb">
              <span className="grow"><b>{x.personName}</b> · <span className="num">{pkStamp(x.sendAt)} · {weekdayName(pkDateOf(x.sendAt), state.settings.lang)}</span>
                {x.sendAt <= new Date().toISOString() && <span className="chip chip-red"> {L.dueSoon}</span>}</span>
              <button className="btn btn-sm btn-primary" onClick={() => {
                setQueue([{ personId: x.personId, name: x.personName, phone: x.phone, text: x.text, status: 'pending' }]);
                update(s => { s.scheduledMessages.find(y => y.id === x.id)!.status = 'done'; }, 'message-scheduled', x.personName);
              }}><Icon name="chat" size={19} />{L.send}</button>
              <button className="btn btn-sm" onClick={() => update(s => { s.scheduledMessages.find(y => y.id === x.id)!.status = 'cancelled'; }, 'message-scheduled', x.personName)}>{L.cancel}</button>
            </div>))}
        </div>
      )}
      {queue.length > 0 && <>
        <div className="card mb"><b>{L.progress}: <span className="num">{qp.sent} / {queue.length}</span> {L.sent} · <span className="num">{done} / {queue.length}</span> ✓</b>
          <div className="progress mt"><div style={{ width: (queue.length ? done / queue.length * 100 : 0) + '%' }} /></div>
          <div className="row wrap mt">
            <label className="f" style={{ margin: 0 }}>{L.schedule}</label>
            <input className="input num" type="datetime-local" style={{ maxWidth: 260 }} value={scheduleAt} onChange={e => setScheduleAt(e.target.value)} />
            <button className="btn btn-sm" disabled={!scheduleAt} onClick={() => {
              const pending = queue.filter(q => q.status === 'pending');
              update(s => {
                pending.forEach(q => s.scheduledMessages.unshift({ id: uid(), personId: q.personId, personName: q.name, phone: q.phone, text: q.text, sendAt: new Date(scheduleAt).toISOString(), status: 'scheduled' }));
                pending.forEach(q => s.messageLog.unshift({ id: uid(), personId: q.personId, personName: q.name, phone: q.phone, text: q.text, status: 'scheduled', at: new Date().toISOString() }));
              }, 'message-scheduled', `${pending.length} — ${scheduleAt}`);
              setQueue([]); c.showToast('✓ ' + scheduleAt);
            }}><Icon name="calendar" size={19} />{L.schedule}</button>
          </div></div>
        {queue.map((q, i) => (
          <div key={q.personId + i} className="card mb">
            <div className="row wrap"><Avatar name={q.name} />
              <b className="grow">{q.name}</b>
              {q.status === 'sent' && <span className="chip chip-green">✓ {L.sent}</span>}
              {q.status === 'skipped' && <span className="chip">{L.skip}</span>}
              {(q.status === 'copied' || q.status === 'sms') && <span className="chip chip-blue">✓ {q.status}</span>}
              {q.status === 'pending' && <span className="chip chip-amber">{L.pending}</span>}
              {!waNumber(q.phone) && <span className="chip chip-red"><Icon name="alert" size={15} />{L.noNumber}</span>}
            </div>
            <label className="f">{L.preview}</label>
            <textarea className="input" rows={6} value={q.text} readOnly={c.role === 'viewer'} onChange={e => setQueue(queue.map((x, j) => j === i ? { ...x, text: e.target.value } : x))} />
            <div className="row wrap mt">
              {waNumber(q.phone) ? (
                c.role === 'viewer'
                  ? <span className="chip"><Icon name="eye" size={16} />{L.viewer}</span>
                  : <a className="btn btn-primary" style={{ textDecoration: 'none' }} target="_blank" rel="noreferrer"
                      href={waLink(q.phone, q.text)} onClick={() => mark(i, 'sent')}><Icon name="chat" />WhatsApp {L.send}</a>
              ) : <>
                <a className="btn" style={{ textDecoration: 'none' }} href={`sms:?&body=${encodeURIComponent(q.text)}`} onClick={() => mark(i, 'sms')}>{L.sms}</a>
                <button className="btn" onClick={() => { navigator.clipboard?.writeText(q.text); mark(i, 'copied'); c.showToast('✓ ' + L.copy); }}>{L.copy}</button>
              </>}
              <button className="btn" onClick={() => { navigator.clipboard?.writeText(q.text); c.showToast('✓ ' + L.copy); }}>{L.copy}</button>
              {state.settings.whatsappMode === 'B' && (
                <button className="btn btn-accent" disabled={apiBusy || !waNumber(q.phone) || !!state.settings.killWhatsappAuto} onClick={async () => {
                  setApiBusy(true);
                  const res = await sendWhatsAppApi(state.settings.whatsappApiToken, state.settings.whatsappPhoneNumberId, q.phone, q.text);
                  setApiBusy(false);
                  if (res.ok) { mark(i, 'sent'); c.success('✓ ' + res.message); }
                  else {
                    update(s => s.messageLog.unshift({ id: uid(), personId: q.personId, personName: q.name, phone: q.phone, text: q.text, status: 'failed', at: new Date().toISOString() }),
                      'message', `${q.name} — failed`);
                    c.showToast('✗ ' + res.message);
                  }
                }}><Icon name="bolt" />{L.sendApi}</button>
              )}
              <button className="btn" disabled={c.role === 'viewer'} onClick={() => mark(i, 'skipped')}>{L.skip}</button>
            </div>
          </div>
        ))}
      </>}
      {queue.length === 0 && <EmptyState text={L.empty} />}
    </div>
  );
}

/* ================= World-best (Top 10) sections ================= */

/** Weekly Pay Run (Hafta): review → approve → pays + locks those days. */
function PayRunView(c: Ctx) {
  const { state, L, update, site } = c;
  const pr = state.settings.payRules;
  const [anchor, setAnchor] = useState(today());
  const range = weekRange(anchor, pr.weekStart);
  const draft = useMemo(() => site ? buildPayRun(state, site.id, range.from, range.to, pr.weekStart) : null, [state, site, range.from, range.to, pr.weekStart]);
  const alreadyApproved = site ? state.payRuns.some(r => r.projectId === site.id && r.from === range.from && r.to === range.to && r.status === 'approved') : false;
  if (!site || !draft) return null;
  const slip = (line: { workerId: string; earned: number; advanceRecovered: number; net: number }) => {
    const w = state.workers.find(x => x.id === line.workerId)!;
    printHtml(L.wageSlip, `<h1>${escHtml(signatureName(state))}</h1><p>${escHtml(ownerSignatureLine(state))}</p><h2>${L.wageSlip} — ${escHtml(w.name)}</h2>
      <table><tr><td>${L.date}</td><td>${range.from} → ${range.to} (${weekdayName(range.from, state.settings.lang)} – ${weekdayName(range.to, state.settings.lang)})</td></tr>
      <tr><td>${L.earned}</td><td class="big">${fmtRs(line.earned)}</td></tr>
      <tr><td>${L.advanceRecovered}</td><td>-${fmtRs(line.advanceRecovered)}</td></tr>
      <tr><td><b>${L.net}</b></td><td class="big">${fmtRs(line.net)}</td></tr></table>
      <p style="margin-top:48px">___________________<br>${L.signature} — ${escHtml(w.name)}</p>`);
  };
  return (
    <div className="card mb"><h3><Icon name="wallet" />{L.payRun}</h3>
      <div className="row wrap">
        <input className="input num" type="date" style={{ maxWidth: 200 }} value={anchor} onChange={e => setAnchor(e.target.value)} />
        <span className="chip chip-blue num">{range.from} → {range.to}</span>
        <span className="chip">{pr.weekStart === 'sat' ? L.weekSat : L.weekMon}</span>
        {alreadyApproved && <span className="chip chip-green">✓ {L.payRunApproved} · {L.locked}</span>}
      </div>
      {draft.lines.length ? (
        <div className="table-wrap mt"><table className="ledger-table"><thead><tr>
          <th>{L.name}</th><th>{L.earned}</th><th>{L.advanceRecovered}</th><th>{L.net}</th><th>{L.wageSlip}</th>
        </tr></thead><tbody>
          {draft.lines.map(l => { const w = state.workers.find(x => x.id === l.workerId)!; return (
            <tr key={l.workerId}><td>{w.name}<div className="small muted">{l.days} {L.attendance} · {L.advanceOpen}: {fmtRs(workerLedger(state, w.id).advanceOpen)}</div></td>
              <td className="num">{fmtRs(l.earned)}</td><td className="num">-{fmtRs(l.advanceRecovered)}</td>
              <td className="num"><b>{fmtRs(l.net)}</b></td>
              <td><button className="btn btn-sm" onClick={() => slip(l)}><Icon name="file" size={19} />{L.wageSlip}</button></td></tr>); })}
          <tr><td><b>{L.total}</b></td><td className="num"><b>{fmtRs(draft.totalEarned)}</b></td>
            <td className="num"><b>-{fmtRs(draft.totalRecovered)}</b></td><td className="num"><b>{fmtRs(draft.totalNet)}</b></td><td /></tr>
        </tbody></table></div>
      ) : <p className="muted mt">{alreadyApproved ? L.payRunApproved + ' ✓' : L.empty}</p>}
      <div className="row wrap mt">
        <button className="btn btn-primary" disabled={!draft.lines.length || alreadyApproved || c.role !== 'owner'} onClick={() => {
          const runId = uid();
          update(s => {
            const lines = draft.lines.map(l => ({ workerId: l.workerId, earned: l.earned, advanceRecovered: l.advanceRecovered, net: l.net, paymentId: l.net > 0 ? uid() : undefined }));
            s.payRuns.push({ id: runId, projectId: site.id, from: range.from, to: range.to, weekStart: pr.weekStart, status: 'approved', lines, createdAt: new Date().toISOString(), approvedAt: new Date().toISOString() });
            for (const l of lines) if (l.net > 0) s.workerPayments.unshift({ id: l.paymentId!, workerId: l.workerId, projectId: site.id, date: range.to, amount: l.net, type: 'weekly', note: `Hafta ${range.from} – ${range.to}`, voided: false, payRunId: runId });
          }, 'payrun-approve', `Hafta ${range.from} → ${range.to} — ${fmtRs(draft.totalNet)}`);
          c.success('✓ ' + L.payRunApproved);
        }}>✓ {L.approve} ({fmtRs(draft.totalNet)})</button>
      </div>
      {state.payRuns.filter(r => r.projectId === site.id).length > 0 && (
        <div className="mt">{state.payRuns.filter(r => r.projectId === site.id).map(r => (
          <p key={r.id} className="small num">{r.from} → {r.to} · <span className={'chip ' + (r.status === 'approved' ? 'chip-green' : 'chip-amber')}>{r.status === 'approved' ? L.payRunApproved : L.payRunDraft}</span> · {L.net} {fmtRs(sum(r.lines.map(l => l.net)))}</p>))}
        </div>
      )}
    </div>
  );
}

/** Muster Roll: month grid P/½/A/L/H/W/D + wage totals, printable. */
function MusterRollView(c: Ctx) {
  const { state, L, site } = c;
  const [month, setMonth] = useState(today().slice(0, 7));
  if (!site) return null;
  const roll = musterRoll(state, site.id, month);
  const print = () => printHtml(L.musterRoll, `<h1>${escHtml(signatureName(state))}</h1><p>${escHtml(ownerSignatureLine(state))}</p>
    <h2>${L.musterRoll} — ${escHtml(site.name)} — ${month}</h2>
    <table><tr><th>${L.name}</th>${Array.from({ length: roll.daysInMonth }, (_, i) => `<th>${i + 1}</th>`).join('')}<th>${L.earned}</th><th>${L.paid}</th><th>${L.balance}</th></tr>
    ${roll.rows.map(r => `<tr><td>${escHtml(r.worker.name)}</td>${r.days.map(d => `<td>${d.code}${d.sub ? '*' : ''}${d.ot ? '+' + d.ot + 'h' : ''}</td>`).join('')}<td>${fmtRs(r.earned)}</td><td>${fmtRs(r.paid)}</td><td>${fmtRs(r.balance)}</td></tr>`).join('')}</table>
    <p>P = ${L.full} · ½ = ${L.half} · A = ${L.absent} · L = ${L.leave} · H = ${L.holiday} · W = ${L.weeklyoff} · D = ${L.double} · * = ${L.badli}</p>
    ${roll.rows.flatMap(r => r.days.map((d, i) => d.sub ? `<p>* ${escHtml(r.worker.name)} — ${i + 1} ${month}: ${L.badli} ${escHtml(d.sub)}</p>` : '')).join('')}
    ${roll.rows.flatMap(r => r.days.map((d, i) => d.reason ? `<p>${escHtml(r.worker.name)} — ${i + 1} ${month}: ${L.wajah} ${escHtml(d.reason)}</p>` : '')).join('')}
    <p style="margin-top:48px">___________________<br>${L.signature}</p>`);
  return (
    <div className="card mb"><h3><Icon name="calendar" />{L.musterRoll}</h3>
      <div className="row wrap"><input className="input num" type="month" style={{ maxWidth: 200 }} value={month} onChange={e => setMonth(e.target.value)} />
        <button className="btn btn-sm" onClick={print}><Icon name="file" size={19} />PDF / {L.printSlip}</button></div>
      {roll.rows.length ? (
        <div className="table-wrap mt"><table className="ledger-table"><thead><tr>
          <th>{L.name}</th>{Array.from({ length: roll.daysInMonth }, (_, i) => <th key={i} className="num">{i + 1}</th>)}
          <th>{L.earned}</th><th>{L.balance}</th>
        </tr></thead><tbody>
          {roll.rows.map(r => (
            <tr key={r.worker.id}><td>{r.worker.name}</td>
              {r.days.map((d, i) => <td key={i} className="num" title={d.sub ? `${L.badli}: ${d.sub}` : undefined}><b>{d.code}</b>{d.sub && <span className="chip chip-amber" style={{ padding: '0 .35rem' }}>*</span>}{d.ot ? <span className="small">+{d.ot}h</span> : ''}</td>)}
              <td className="num">{fmtRs(r.earned)}</td><td className="num"><b>{fmtRs(r.balance)}</b></td></tr>
          ))}
        </tbody></table></div>
      ) : <p className="muted mt">{L.empty}</p>}
      <p className="small muted mt">P = {L.full} · ½ = {L.half} · A = {L.absent} · L = {L.leave} · H = {L.holiday} · W = {L.weeklyoff} · D = {L.double} · * = {L.badli}</p>
      {roll.rows.flatMap(r => r.days.map((d, i) => d.sub ? (
        <p key={r.worker.id + i} className="small mt"><span className="chip chip-amber">*</span> {r.worker.name} — <span className="num">{i + 1} {month}</span>: {L.badli} <b>{d.sub}</b></p>
      ) : null))}
      {roll.rows.flatMap(r => r.days.map((d, i) => d.reason ? (
        <p key={'r' + r.worker.id + i} className="small mt"><span className="chip chip-red">{L.absent}</span> {r.worker.name} — <span className="num">{i + 1} {month}</span>: {L.wajah} <b>{d.reason}</b></p>
      ) : null))}
    </div>
  );
}

/** Ageing: who owes, how old is it. */
function AgeingView(c: Ctx) {
  const { state, L } = c;
  const rows = ageingReport(state, today(), c.site?.id);
  return (
    <div className="card mb"><h3><Icon name="clock" />{L.ageing}</h3>
      {rows.length ? (
        <div className="table-wrap"><table className="ledger-table"><thead><tr>
          <th>{L.name}</th><th>{L.balance}</th><th>{L.oldestUnpaid}</th><th>{L.ageDays}</th><th>Bucket</th>
        </tr></thead><tbody>
          {rows.map(r => (
            <tr key={r.personId}><td>{r.name} <span className="chip">{r.kind}</span></td>
              <td className="num"><b>{fmtRs(r.balance)}</b></td>
              <td className="num">{r.oldestUnpaid} · {weekdayName(r.oldestUnpaid, state.settings.lang)}</td>
              <td className="num">{r.ageDays}</td>
              <td><span className={'chip ' + (r.bucket === '60+' ? 'chip-red' : r.bucket === '31–60' ? 'chip-amber' : 'chip-blue')}>{r.bucket}</span></td></tr>
          ))}
        </tbody></table></div>
      ) : <p className="muted">{L.empty}</p>}
    </div>
  );
}

/** Budget vs actual (BOQ) + retention per site. */
function BudgetView(c: Ctx) {
  const { state, L, update } = c;
  return (
    <div className="card mb"><h3><Icon name="chart" />{L.budget} vs {L.actual} · {L.retention}</h3>
      {(c.site ? [c.site] : []).map(p => { const b = budgetVsActual(state, p); const ret = retentionFor(state, p); return (
        <div key={p.id} className="mb">
          <b>{p.name}</b>
          {b.hasBudget && b.total.overrun && <span className="chip chip-red"> ⚠ {L.overrunAlert}</span>}
          <div className="stat-grid mt">
            <div><div className="muted small">{L.labor}: {L.budget} / {L.actual}</div><b className="num">{fmtRs(b.labor.budget)} / {fmtRs(b.labor.actual)}</b>
              <div className="small num">{L.variance}: {fmtRs(b.labor.variance)} · {b.labor.pct}%</div></div>
            <div><div className="muted small">{L.material}: {L.budget} / {L.actual}</div><b className="num">{fmtRs(b.material.budget)} / {fmtRs(b.material.actual)}</b>
              <div className="small num">{L.variance}: {fmtRs(b.material.variance)} · {b.material.pct}%</div></div>
            <div><div className="muted small">{L.retention} ({ret.pct}%)</div><b className="num">{fmtRs(ret.held)}</b>
              <div className="small num">{L.releaseRetention}: {fmtRs(ret.released)}</div></div>
          </div>
          <div className="grid2 mt">
            <div><label className="f">{L.labor} {L.budget}</label><input className="input num" type="number" defaultValue={p.budgetLabor ?? 0} disabled={c.role !== 'owner'}
              onBlur={e => update(s => { s.projects.find(x => x.id === p.id)!.budgetLabor = num(e.target.value); }, 'budget', p.name + ' budget labor')} /></div>
            <div><label className="f">{L.material} {L.budget}</label><input className="input num" type="number" defaultValue={p.budgetMaterial ?? 0} disabled={c.role !== 'owner'}
              onBlur={e => update(s => { s.projects.find(x => x.id === p.id)!.budgetMaterial = num(e.target.value); }, 'budget', p.name + ' budget material')} /></div>
            <div><label className="f">{L.retentionPct} % (0 = OFF)</label><input className="input num" type="number" min={0} max={10} defaultValue={p.retentionPct ?? 0} disabled={c.role !== 'owner'}
              onBlur={e => update(s => { s.projects.find(x => x.id === p.id)!.retentionPct = Math.max(0, Math.min(10, Number(e.target.value) || 0)); }, 'retention', p.name + ' retention %')} /></div>
            <div><label className="f">—</label><button className="btn btn-sm" disabled={c.role !== 'owner' || ret.held <= 0} onClick={() => {
              update(s => {
                const pr = s.projects.find(x => x.id === p.id)!;
                s.ownerPayments.unshift({ id: uid(), projectId: p.id, ownerId: p.ownerId, date: today(), amount: ret.held, method: 'Retention release', note: L.releaseRetention, voided: false });
                pr.retentionReleased = (pr.retentionReleased ?? 0) + ret.held;
              }, 'retention-release', `${p.name} — ${fmtRs(ret.held)}`);
              c.success('✓ ' + L.releaseRetention);
            }}>{L.releaseRetention} ({fmtRs(ret.held)})</button></div>
          </div>
        </div>); })}
    </div>
  );
}

/** Material stock per site: in/out + low-stock alert. */
function StockView(c: Ctx) {
  const { state, L, update, site } = c;
  const [item, setItem] = useState(''); const [cat, setCat] = useState('Cement');
  const [qty, setQty] = useState(''); const [unit, setUnit] = useState('bags'); const [rate, setRate] = useState('');
  const [dir, setDir] = useState<'in' | 'out'>('in'); const [date, setDate] = useState(today());
  if (!site) return null;
  const s = stockSummary(state, site.id, state.settings.payRules.lowStockQty);
  return (
    <div className="card mb"><h3><Icon name="box" />{L.stock} — {site.name}</h3>
      {s.low.length > 0 && <p><span className="chip chip-red">⚠ {L.lowStock}: {s.low.map(x => `${x.item} (${x.qty} ${x.unit})`).join(' · ')}</span></p>}
      <div className="grid2">
        <div><label className="f">{L.item}</label><input className="input" value={item} onChange={e => setItem(e.target.value)} placeholder="Cement 50kg" /></div>
        <div><label className="f">{L.category}</label><select className="input" value={cat} onChange={e => setCat(e.target.value)}>
          {EXPENSE_CATEGORIES.map(x => <option key={x} value={x}>{x}</option>)}</select></div>
        <div><label className="f">{L.qtyShort}</label><input className="input num" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></div>
        <div><label className="f">{L.unit}</label><select className="input" value={unit} onChange={e => setUnit(e.target.value)}>
          {['bags', 'kg', 'tons', 'sq ft', 'pieces', 'litres'].map(u => <option key={u}>{u}</option>)}</select></div>
        <div><label className="f">{L.unitRate}</label><input className="input num" inputMode="numeric" value={rate} onChange={e => setRate(e.target.value)} /></div>
        <div><label className="f">{L.date}</label><input className="input num" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      </div>
      <div className="row wrap mt">
        <button className={'btn btn-sm' + (dir === 'in' ? ' btn-primary' : '')} onClick={() => setDir('in')}>+ {L.stockIn}</button>
        <button className={'btn btn-sm' + (dir === 'out' ? ' btn-accent' : '')} onClick={() => setDir('out')}>− {L.stockOut}</button>
        <button className="btn btn-primary" disabled={!item || !(Number(qty) > 0) || !num(rate) || c.role === 'viewer'} onClick={() => {
          update(s2 => s2.stockEntries.push({ id: uid(), projectId: site.id, date, category: cat, item, qty: Number(qty), unit, unitRate: num(rate), direction: dir, note: '', voided: false }),
            'stock', `${item} ${dir} ${qty} ${unit}`);
          setItem(''); setQty(''); setRate(''); c.success('✓ ' + L.save);
        }}>✓ {L.save}</button>
      </div>
      {s.rows.length ? (
        <div className="table-wrap mt"><table className="ledger-table"><thead><tr>
          <th>{L.item}</th><th>{L.stockQty}</th><th>{L.stockValue}</th><th />
        </tr></thead><tbody>
          {s.rows.map(r => (
            <tr key={r.category + r.item}><td>{r.item} <span className="chip">{r.category}</span></td>
              <td className="num">{r.qty} {r.unit} {r.qty <= state.settings.payRules.lowStockQty && <span className="chip chip-red">{L.lowStock}</span>}</td>
              <td className="num">{fmtRs(r.value)}</td><td /></tr>
          ))}
          <tr><td><b>{L.total}</b></td><td /><td className="num"><b>{fmtRs(s.totalValue)}</b></td><td /></tr>
        </tbody></table></div>
      ) : <p className="muted mt">{L.empty}</p>}
      {state.stockEntries.filter(e => e.projectId === site.id && !e.voided).slice(-8).reverse().map(e => (
        <div key={e.id} className={'row between small mt' + (e.voided ? ' voided' : '')}>
          <span>{fmtDateWeek(e.date, state.settings.lang)} · {e.item} — {e.direction === 'in' ? '+' : '−'}{e.qty} {e.unit} · {fmtRs(e.qty * e.unitRate)}</span>
          {e.voided ? <><span className="chip chip-red">{L.void}</span>
            {c.role === 'owner' && <button className="btn btn-sm" onClick={() => {
              update(s2 => { s2.stockEntries.find(x => x.id === e.id)!.voided = false; }, 'void-undo', e.item);
              c.showToast('✓ ' + L.restoreItem);
            }}>↺ {L.restoreItem}</button>}</>
          : c.role === 'owner' && <button className="btn btn-sm btn-ghost" onClick={() => {
            update(s2 => { s2.stockEntries.find(x => x.id === e.id)!.voided = true; }, 'void', `${e.item} ${e.direction} ${e.qty} ${e.unit}`);
            c.showToast('✓ ' + L.void, () => update(s2 => { s2.stockEntries.find(x => x.id === e.id)!.voided = false; }, 'void-undo', e.item));
          }}>{L.voidIt}</button>}
        </div>
      ))}
    </div>
  );
}

function Report(c: Ctx) {
  const { state, L } = c; const site = c.site;
  const [search, setSearch] = useState('');
  const exportCsv = () => {
    const rows: (string | number)[][] = [['Theke Daar Khata export', today()], [],
      ['Site', 'Owner', 'Contract', 'Variations', 'Total', 'Received', 'Remaining', 'Labor', 'Material', 'Profit']];
    (site ? [site] : []).forEach(p => { const tot = projectTotals(state, p); const o = state.owners.find(x => x.id === p.ownerId);
      rows.push([p.name, o?.name ?? '', tot.contractTotal - tot.variations, tot.variations, tot.contractTotal, tot.received, tot.remaining, tot.labor, tot.material, tot.profit]); });
    rows.push([], ['Person', 'Type', 'Dihaadiyan (days)', 'Earned/Bought', 'Paid', 'Balance', 'Full days', 'Half days']);
    (site ? siteWorkers(state, site.id) : []).forEach(w => { const led = workerLedger(state, w.id, site?.id); rows.push([w.name, w.type, led.dihaadi, led.earned, led.paid, led.balance, led.fullDays, led.halfDays]); });
    const lt = laborTotals(state, site?.id);
    rows.push(['Mazdoor+Mistri Total', '', lt.all.dihaadi, lt.all.earned, lt.all.paid, lt.all.baqaya, '', '']);
    rows.push([], ['Attendance', 'Worker', 'Date', 'Status', 'Reason for leave', 'Badli (substitute)', 'Rate used', 'Amount']);
    state.attendance.filter(a => !a.voided && !!site && a.projectId === site.id && siteWorkers(state, site.id).some(w => w.id === a.workerId)).forEach(a => rows.push(['', state.workers.find(w => w.id === a.workerId)?.name ?? '', a.date, a.status, a.absentReason ?? '', a.substituteName ?? '', a.rateUsed, a.amount]));
    download('theke-daar-khata.csv', '﻿' + toCsv(rows), 'text/csv;charset=utf-8');
  };
  const [month, setMonth] = useState(today().slice(0, 7));
  const mr = monthlyReport(state, month, site?.id);
  const monthLabor = mr.labor; const monthIn = mr.cashIn; const monthOut = mr.cashOut;
  const maxBar = Math.max(1, site ? projectTotals(state, site).contractTotal : 1);
  return (
    <div>
      <h2 className="section-title"><Icon name="chart" size={26} />{L.report}{site ? ` — ${site.name}` : ''}</h2>
      <div className="row wrap mb"><label className="f" style={{ margin: 0 }}>{L.month}</label>
        <input className="input num" type="month" style={{ maxWidth: 220 }} value={month} onChange={e => setMonth(e.target.value)} />
        <button className="btn btn-sm" onClick={() => c.setTab('quotation')}><Icon name="file" size={19} />{L.quotation}</button></div>
      <div className="stat-grid mb">
        <div className="card stat-card"><span className="well well-green"><Icon name="arrowDown" size={22} /></span><div className="muted small">{month} · {L.cashIn}</div><div className="big-num num pos">{fmtRs(monthIn)}</div></div>
        <div className="card stat-card"><span className="well well-amber"><Icon name="arrowUp" size={22} /></span><div className="muted small">{month} · {L.cashOut}</div><div className="big-num num neg">{fmtRs(monthOut)}</div></div>
        <div className="card stat-card"><span className="well well-teal"><Icon name="people" size={22} /></span><div className="muted small">{month} · {L.labor}</div><div className="big-num num">{fmtRs(monthLabor)}</div></div>
        <div className="card stat-card"><span className="well well-blue"><Icon name="box" size={22} /></span><div className="muted small">{month} · {L.material}</div><div className="big-num num">{fmtRs(mr.material)}</div></div>
        <div className="card stat-card"><span className="well well-teal"><Icon name="chart" size={22} /></span><div className="muted small">{month} · {L.net}</div><div className={'big-num num ' + (mr.net >= 0 ? 'pos' : 'neg')}>{fmtRs(mr.net)}</div></div>
      </div>
      {Object.keys(mr.byCategory).length > 0 && (
        <div className="card mb"><h3>{L.material} — {L.category} ({month})</h3>
          {EXPENSE_CATEGORIES.filter(cat => mr.byCategory[cat]).map(cat => (
            <div key={cat} className="row wrap"><span className="grow">{catLabel(cat, state.settings.lang)}</span><b className="num">{fmtRs(mr.byCategory[cat])}</b></div>))}
        </div>
      )}
            <LaborTotalsCard {...c} />
      {site && (() => { const abs = state.attendance.filter(a => a.projectId === site.id && !a.voided && a.date.startsWith(month) && isGairHaazirStatus(a.status) && siteWorkers(state, site.id).some(w => w.id === a.workerId)).sort((a, b) => a.date.localeCompare(b.date));
        return <div className="card mb"><h3>✕ {L.gairHaazirList} — {month} <span className="chip chip-red">{abs.length}</span></h3>
          {abs.map(a => <p key={a.id} className="small"><span className="num">{a.date} · {weekdayName(a.date, state.settings.lang)}</span> · <b>{state.workers.find(w => w.id === a.workerId)?.name}</b> · {L[a.status]}{a.absentReason ? <> — {L.wajah}: <b>{a.absentReason}</b></> : ''}</p>)}
          {!abs.length && <p className="muted">{L.empty}</p>}
        </div>; })()} {site && <div className="card mb"><h3><Icon name="box" />{L.mushtarka} — {site.name}</h3>
        <p className="small muted">{L.mushtarkaHint}</p>
        {sharedExpensesOf(state, site.id).map(r => (
          <div key={r.id} className={'row wrap ' + (r.voided ? 'voided' : '')}>
            <span className="grow"><span className="num">{r.date} · {weekdayName(r.date, state.settings.lang)}</span> · <b>{r.item}</b>{r.note ? ' · ' + r.note : ''}</span>
            <b className="num">{fmtRs(r.amount)}</b>{r.voided && <span className="chip chip-red">{L.void}</span>}
          </div>))}
        <div className="day-total"><b className="grow">{L.mushtarkaTotal}</b><span className="big-num num">{fmtRs(sharedExpenseTotal(state, site.id))}</span></div>
      </div>}
      <div className="card mb"><h3>{L.site} — {L.profit}</h3>
        {(site ? [site] : []).map(p => { const tot = projectTotals(state, p); return (
          <div key={p.id} className="mb"><div className="row wrap"><b className="grow">{p.name}</b>
            <span className="num">{fmtRs(tot.received)} / {fmtRs(tot.contractTotal)}</span>
            <span className={'chip ' + (tot.profit >= 0 ? 'chip-green' : 'chip-red')}>{L.profit}: {fmtRs(tot.profit)}</span></div>
            <div className="progress mt"><div style={{ width: Math.min(100, tot.contractTotal / maxBar * 100) + '%', background: 'var(--accent)' }} /></div>
            <div className="small muted num">{L.labor}: {fmtRs(tot.labor)} · {L.material}: {fmtRs(tot.material)} · {L.baqayaLena}: {remainingText(L, tot)}</div>
          </div>); })}
        {!state.projects.length && <p className="muted">{L.empty}</p>}
      </div>
      <PayRunView {...c} />
      <MusterRollView {...c} />
      <AgeingView {...c} />
      <BudgetView {...c} />
      <StockView {...c} />
      <div className="card mb"><h3>{L.whoOwes}</h3>
        <div className="table-wrap"><table><thead><tr><th>{L.name}</th><th>{L.kulDihaadiyan}</th><th>{L.earned}</th><th>{L.paid}</th><th>{L.balance}</th></tr></thead><tbody>
          {state.owners.filter(o => !site || o.id === site.ownerId).map(o => { const rem = sum(state.projects.filter(p => p.ownerId === o.id && (!site || p.id === site.id)).map(p => projectTotals(state, p).remaining));
            return <tr key={o.id}><td>{o.name} ({L.owner})</td><td className="num">—</td><td className="num">{fmtRs(sum(state.projects.filter(p => p.ownerId === o.id && (!site || p.id === site.id)).map(p => projectTotals(state, p).contractTotal)))}</td>
              <td className="num">{fmtRs(sum(state.projects.filter(p => p.ownerId === o.id && (!site || p.id === site.id)).map(p => projectTotals(state, p).received)))}</td>
              <td className="num neg"><b>{fmtRs(rem)}</b></td></tr>; })}
          {(site ? siteWorkers(state, site.id) : []).map(w => { const led = workerLedger(state, w.id, site?.id);
            return <tr key={w.id}><td>{w.name} ({L[w.type]})</td><td className="num">{w.kind === 'daily' && w.type !== 'supplier' ? fmtDihaadi(led.dihaadi) : '—'}</td><td className="num">{fmtRs(led.earned)}</td>
              <td className="num">{fmtRs(led.paid)}</td><td className={'num ' + (led.balance < 0 ? 'neg' : 'pos')}><b>{fmtRs(led.balance)}</b>
              {led.balance < 0 && <span className="chip chip-red">{L.advanceGiven}</span>}</td></tr>; })}
        </tbody></table></div>
        <div className="row wrap mt">
          <button className="btn btn-accent" onClick={() => { saveExcel(state); c.showToast('✓ ' + L.excelSaved); }}><Icon name="download" />{L.excelSave}</button>
          <button className="btn btn-primary" onClick={exportCsv}><Icon name="download" />{L.exportCsv}</button>
          <button className="btn" onClick={() => { if (confirm(L.backupWarning)) (() => { const env = makeBackupEnvelope(sanitizeStateForExport(state)); const v = verifyBackupData(JSON.parse(JSON.stringify(env))); if (!v.ok) { c.showToast('✗ Backup verify nahi hua — dobara koshish karein'); return; } download('theke-daar-khata-backup.json', JSON.stringify(env, null, 2), 'application/json'); c.success('✓ Backup verify ho gaya — ' + v.summary.workers + ' bande, ' + v.summary.sites + ' site'); })(); }}><Icon name="download" />JSON {L.backup}</button>
          <button className="btn" onClick={() => printHtml(L.report, `<h1>${escHtml(signatureName(state))}</h1><p>${escHtml(ownerSignatureLine(state))}</p><h2>${L.report} — ${month}</h2>
            <table><tr><td>${L.cashIn}</td><td>${fmtRs(monthIn)}</td></tr><tr><td>${L.cashOut}</td><td>${fmtRs(monthOut)}</td></tr>
            <tr><td>${L.labor}</td><td>${fmtRs(monthLabor)}</td></tr><tr><td>${L.material}</td><td>${fmtRs(mr.material)}</td></tr>
            <tr><td><b>${L.net}</b></td><td class="big">${fmtRs(mr.net)}</td></tr></table>
            <h2>${escHtml(site?.name ?? '')}</h2><table>${(site ? [site] : []).map(p2 => { const t2 = projectTotals(state, p2);
              return `<tr><td>${escHtml(p2.name)}</td><td>${fmtRs(t2.contractTotal)}</td><td>${fmtRs(t2.received)}</td><td>${fmtRs(t2.remaining)}</td><td>${fmtRs(t2.profit)}</td></tr>`; }).join('')}</table>
            <h2>${L.whoOwes}</h2><table>${(site ? siteWorkers(state, site.id) : []).map(w2 => { const l2 = workerLedger(state, w2.id, site?.id);
              return `<tr><td>${escHtml(w2.name)}</td><td>${fmtRs(l2.earned)}</td><td>${fmtRs(l2.paid)}</td><td>${fmtRs(l2.balance)}</td></tr>`; }).join('')}</table>`)}><Icon name="file" />PDF {L.report}</button>
          <button className="btn" onClick={() => c.setTab('send')}><Icon name="chat" />{L.sendAll}</button>
        </div>
      </div>
      <div className="card mb"><h3>{L.messageLog}</h3>
        <input className="input mb" placeholder={L.search} value={search} onChange={e => setSearch(e.target.value)} />
        {state.messageLog.filter(m => !search || (m.personName + m.text).toLowerCase().includes(search.toLowerCase())).slice(0, 30).map(m => (
          <div key={m.id} className="mb"><span className="chip">{m.status}</span> <b>{m.personName}</b>
            <span className="muted small num"> {pkStamp(m.at)}</span>
            <pre className="small" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: '.3rem 0' }}>{m.text}</pre></div>
        ))}
        {!state.messageLog.length && <p className="muted">{L.empty}</p>}
      </div>
      <div className="card"><h3>{L.audit}</h3>
        {(() => { const chain = verifyAuditChain(state.audit); return (
          <p className="small"><span className={'chip ' + (chain.ok ? 'chip-green' : 'chip-red')}>
            {chain.ok ? L.auditChainOk : L.auditChainBad}</span>
            {' '}<span className="muted num">{chain.sealed} · {chain.legacy} {L.auditLegacy}</span></p>); })()}
        {state.audit.slice(0, 40).map(a => <p key={a.id} className="small"><span className="muted num">{pkStamp(a.at)}</span>{a.actor && <> · <b className="num">{a.actor}</b></>} — {a.detail || a.action}
          {a.oldValue && <> · <span className="num">{a.oldValue} → {a.newValue}</span></>}</p>)}
      </div>
    </div>
  );
}

/** App Owner card: naam + Gmail + Owner badge. Munshi/Viewer sirf dekh sakte hain;
 *  Owner khud PIN confirm karke badal sakta hai (audit log ke saath).
 *  PIN set na ho to pehle yahin Owner PIN banane ka flow hai. Gmail password kabhi nahi. */
function OwnerCard(c: Ctx) {
  const { state, L, update } = c;
  const owner = appOwnerOf(state);
  const [name, setName] = useState(owner.name);
  const [email, setEmail] = useState(owner.email);
  const [pinConfirm, setPinConfirm] = useState('');
  const [newPin, setNewPin] = useState('');
  const ownerPinHash = state.settings.rolePins.owner || state.settings.pinHash;
  const isOwner = c.role === 'owner';
  return (
    <div className="card mb owner-card">
      <div className="owner-head">
        <span className="owner-crown owner-crown-lg"><Icon name="crown" size={30} /></span>
        <div className="grow">
          <h3 style={{ margin: 0 }}>{L.appOwner}</h3>
          <div className="owner-name">{owner.name} <span className="chip chip-amber">{L.ownerBadge}</span></div>
          <div className="small muted num owner-email" dir="ltr"><Icon name="mail" size={15} /> {owner.email}</div>
        </div>
      </div>
      <p className="small muted">{L.ownerHint}</p>
      {!isOwner && <p className="small"><span className="chip chip-blue">{L.ownerOnlyView}</span></p>}
      {isOwner && !ownerPinHash && (
        <div>
          <p className="small"><span className="chip chip-amber">{L.ownerPinFirst}</span></p>
          <div className="row wrap">
            <input className="input num" style={{ maxWidth: 180 }} inputMode="numeric" maxLength={4} value={newPin}
              onChange={e => setNewPin(e.target.value.replace(/\D/g, ''))} placeholder="1234" aria-label={L.setOwnerPin} />
            <button className="btn btn-primary" disabled={newPin.length !== 4} onClick={async () => {
              const h = await hashPinSecure(newPin);
              update(s => { s.settings.rolePins.owner = h; s.settings.pinHash = h; }, 'role-pin', 'owner PIN set (Owner card)');
              c.setUnlocked(true); // pehla PIN lagte hi app lock na ho jaye
              setNewPin(''); c.showToast('✓ PIN');
            }}>{L.setOwnerPin}</button>
          </div>
        </div>
      )}
      {isOwner && ownerPinHash && (
        <div>
          <h3 className="mt">{L.ownerChange}</h3>
          <label className="f">{L.name}</label>
          <input className="input" value={name} onChange={e => setName(e.target.value)} />
          <label className="f">{L.ownerGmail}</label>
          <input className="input num" dir="ltr" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@gmail.com" />
          <label className="f">{L.ownerPinConfirm}</label>
          <input className="input num" style={{ maxWidth: 180 }} inputMode="numeric" maxLength={4} value={pinConfirm}
            onChange={e => setPinConfirm(e.target.value.replace(/\D/g, ''))} placeholder="1234" />
          <div className="row wrap mt">
            <button className="btn btn-accent" disabled={pinConfirm.length !== 4 || !name.trim()} onClick={async () => {
              if (!isValidEmail(email)) { c.showToast(L.ownerEmailBad); return; }
              if (pinLockRemainingMs(loadPinLock()) > 0) { c.showToast(L.pinLocked); return; }
              const v = await verifyPin(pinConfirm, ownerPinHash);
              if (!v.ok) savePinLock(registerPinFailure(loadPinLock())); else clearPinLock();
              const pinOk = v.ok;
              if (!canChangeAppOwner(c.role, pinOk)) { c.showToast(L.wrongPin); return; }
              const oldLabel = `${owner.name} <${owner.email}>`;
              update(s => { applyAppOwnerChange(s, c.role, pinOk, name, email); },
                'app-owner', `Owner account: ${name.trim()} <${email.trim().toLowerCase()}>`, oldLabel, `${name.trim()} <${email.trim().toLowerCase()}>`);
              setPinConfirm(''); c.success('✓ ' + L.ownerSaved);
            }}><Icon name="crown" />{L.save}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Google "G" nishan (asal rang) — Gmail login button ke liye. */
function GoogleG({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ flex: 'none' }}>
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/>
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/>
    </svg>
  );
}

/** Gmail Login card (Settings) — login, sync status, logout, backup restore. */
function GmailCard(c: Ctx) {
  const { state, L } = c;
  const user = c.gmailUser;
  const [backupAt, setBackupAt] = useState('');
  useEffect(() => {
    if (!user) { setBackupAt(''); return; }
    loadUidBackup(user.uid).then(b => setBackupAt(b?.at ?? '')).catch(() => setBackupAt(''));
  }, [user?.uid, c.syncPhase]);
  const phaseText = c.syncPhase === 'synced' ? L.gmailSynced
    : c.syncPhase === 'syncing' ? L.gmailSyncing
    : c.syncPhase === 'waiting-net' ? L.gmailWaitingNet
    : c.syncPhase === 'conflict' ? L.gmailConflictTitle
    : c.syncPhase === 'error' ? L.gmailError : L.gmailNoLogin;
  const phaseChip = c.syncPhase === 'synced' ? 'chip chip-green'
    : c.syncPhase === 'error' || c.syncPhase === 'conflict' ? 'chip chip-red' : 'chip chip-amber';
  return (
    <div className="card mb gmail-card">
      <h3><GoogleG size={24} />{L.gmailLogin}</h3>
      <p className="small muted">{L.gmailHint}</p>
      {user ? (
        <div>
          <div className="row wrap" style={{ alignItems: 'center', gap: 12 }}>
            {user.photo
              ? <img className="gmail-photo" src={user.photo} alt="" referrerPolicy="no-referrer" />
              : <span className="owner-crown"><Icon name="user" size={24} /></span>}
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="owner-name">{user.name || user.email}</div>
              <div className="small muted num owner-email" dir="ltr">{user.email}</div>
              {user.email.toLowerCase() === appOwnerOf(state).email.toLowerCase()
                && <span className="chip chip-amber">{L.gmailOwnerMatch}</span>}
            </div>
          </div>
          <p className="small mt"><span className={phaseChip}>{phaseText}</span>
            {c.gmailLastSync && <> · {L.gmailLastSync}: <b className="num">{pkStamp(c.gmailLastSync)}</b></>}</p>
          <div className="row wrap mt">
            <button className="btn btn-primary" disabled={c.gmailBusy || c.syncPhase === 'syncing'} onClick={c.gmailSyncNow}>
              <Icon name="cloud" />{c.syncPhase === 'syncing' ? L.gmailSyncing : L.gmailSyncNow}</button>
            <button className="btn" disabled={c.gmailBusy} onClick={c.gmailLogout}>{L.gmailLogout}</button>
          </div>
          {backupAt && (
            <div className="row wrap mt">
              <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={async () => {
                const b = await loadUidBackup(user.uid);
                if (b && confirm(L.gmailBackupRestore + ' (' + pkStamp(b.at) + ')?')) {
                  await saveUidBackup(user.uid + '-before-restore', state);
                  const merged = mergeRestoredSecrets(state, normalizeState(b.state));
                  merged.updatedAt = new Date().toISOString();
                  c.update(s => Object.assign(s, merged), 'gmail-backup-restore', user.email);
                  c.success('✓ ' + L.restore);
                }
              }}><Icon name="database" />{L.gmailBackupRestore} · <span className="num">{pkStamp(backupAt)}</span></button>
            </div>
          )}
        </div>
      ) : (
        <div>
          <p className="small"><span className="chip chip-amber">{L.gmailNoLogin}</span></p>
          <AuthForm L={L} showToast={c.showToast} />
          <p className="small muted auth-or">{L.authOrGoogle}</p>
          <button className="btn gmail-btn gmail-btn-big" disabled={c.gmailBusy} onClick={c.gmailLogin}>
            <GoogleG size={24} />{c.gmailBusy ? L.gmailSyncing : L.gmailLoginBtn}</button>
        </div>
      )}
    </div>
  );
}

/** Hifazat round 2 (v1.8.6): device unlock, rok switch, SBOM list,
 *  audit record ki mohar check. Sab saaf label ke saath. */
function HifazatCard(c: Ctx) {
  const { state, L, update } = c;
  const [support, setSupport] = useState<DeviceUnlockSupport | ''>('');
  const [sbom, setSbom] = useState<Sbom | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void deviceUnlockSupport().then(setSupport); }, []);
  const chain = verifyAuditChain(state.audit);
  const du = state.settings.deviceUnlock;
  const loadSbom = async (): Promise<Sbom> => {
    if (sbom) return sbom;
    const mod = await import('./lib/sbom.json');
    const data = (mod.default ?? mod) as unknown as Sbom;
    setSbom(data); return data;
  };
  return (
    <div className="card mb"><h3><Icon name="lock" />{L.security}</h3>
      <p className="small muted">{L.deviceUnlockHint}</p>
      {!isFlagEnabled(flagByKey('device-unlock'), state.settings.featureFlags, deviceBucketId(), today())
        ? <p className="small"><span className="chip chip-amber">{L.flagHereOff}</span></p>
        : du
        ? <div className="row wrap">
            <span className="chip chip-green">{L.deviceUnlockOn}</span>
            <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={() =>
              update(s => { s.settings.deviceUnlock = null; }, 'device-unlock-remove', 'device unlock removed')}>{L.deviceUnlockRemove}</button>
          </div>
        : support === 'yes'
          ? <button className="btn btn-accent" disabled={busy || c.role !== 'owner'} onClick={async () => {
              setBusy(true);
              try {
                const reg = await registerDeviceUnlock(appOwnerOf(state).name, 'owner');
                update(s => { s.settings.deviceUnlock = reg; }, 'device-unlock-set', 'device unlock set');
                c.success('✓ ' + L.deviceUnlockOn);
              } catch { c.showToast(L.deviceUnlockFail); }
              setBusy(false);
            }}><Icon name="lock" />{L.deviceUnlockSet}</button>
          : support !== '' && <p className="small"><span className="chip chip-amber">{L.deviceUnlockNoSupport}</span></p>}
      <h3 className="mt">{L.killSwitch}</h3>
      <div className="row wrap">
        <label className="row" style={{ minHeight: 48 }}>
          <input type="checkbox" style={{ width: 26, height: 26 }} disabled={c.role !== 'owner'}
            checked={!!state.settings.killSync}
            onChange={e => update(s => { s.settings.killSync = e.target.checked; },
              e.target.checked ? 'kill-sync-on' : 'kill-sync-off', L.killSync)} />
          {L.killSync}{state.settings.killSync && <span className="chip chip-red">{L.killOn}</span>}</label>
        <label className="row" style={{ minHeight: 48 }}>
          <input type="checkbox" style={{ width: 26, height: 26 }} disabled={c.role !== 'owner'}
            checked={!!state.settings.killWhatsappAuto}
            onChange={e => update(s => { s.settings.killWhatsappAuto = e.target.checked; },
              e.target.checked ? 'kill-whatsapp-on' : 'kill-whatsapp-off', L.killWhatsapp)} />
          {L.killWhatsapp}{state.settings.killWhatsappAuto && <span className="chip chip-red">{L.killOn}</span>}</label>
      </div>
      <h3 className="mt">{L.flagsTitle}</h3>
      <p className="small muted">{L.flagsHint}</p>
      {FEATURE_FLAGS.map(def => {
        const fs = flagState(def, state.settings.featureFlags?.[def.key], deviceBucketId(), today());
        return (
          <div key={def.key} className="mb">
            <p className="small"><b>{state.settings.lang === 'ur' ? def.labelUr : def.labelEn}</b>{' '}
              <span className={'chip ' + (fs.killed ? 'chip-red' : fs.enabledHere ? 'chip-green' : 'chip-amber')}>
                {fs.killed ? L.flagKilled : fs.enabledHere ? L.flagHereOn : L.flagHereOff}</span></p>
            <p className="small muted">{L.flagOwner}: {def.owner} · {L.flagExpires}: <span className="num">{def.expires}</span>
              {fs.expired && <> · {L.flagExpired}</>}</p>
            {!fs.expired && <div className="row wrap">
              {ROLLOUT_STEPS.map(pct => (
                <button key={pct} className={'btn btn-sm num' + (!fs.killed && fs.percent === pct ? ' btn-primary' : '')}
                  disabled={c.role !== 'owner'}
                  onClick={() => update(st => {
                    st.settings.featureFlags = { ...(st.settings.featureFlags ?? {}),
                      [def.key]: { percent: pct, killed: false } };
                  }, 'feature-flag', `${def.key} ${pct}%`)}>{pct}%</button>
              ))}
              <button className={'btn btn-sm' + (fs.killed ? ' btn-accent' : ' btn-danger')}
                disabled={c.role !== 'owner'}
                onClick={() => update(st => {
                  st.settings.featureFlags = { ...(st.settings.featureFlags ?? {}),
                    [def.key]: { percent: fs.percent, killed: !fs.killed } };
                }, fs.killed ? 'feature-flag-unkill' : 'feature-flag-kill', def.key)}>
                {fs.killed ? L.flagUnkill : L.flagKill}</button>
            </div>}
          </div>
        );
      })}
      <h3 className="mt">{L.audit}</h3>
      <p className="small"><span className={'chip ' + (chain.ok ? 'chip-green' : 'chip-red')}>
        {chain.ok ? L.auditChainOk : L.auditChainBad}</span>
        {' '}<span className="muted num">{chain.sealed} · {chain.legacy} {L.auditLegacy}</span></p>
      <h3 className="mt">{L.sbom}</h3>
      <p className="small muted">{L.sbomHint}</p>
      {sbom && <p className="small">
        <span className={'chip ' + (verifySbom(sbom) ? 'chip-green' : 'chip-red')}>
          {verifySbom(sbom) ? L.sbomVerifyOk : L.sbomVerifyBad}</span>
        {' '}<span className="num">{sbom.components.length} · v{sbom.version} · {sbom.hash.slice(0, 16)}…</span></p>}
      {sbom && <div className="small muted num" style={{ maxHeight: 160, overflowY: 'auto' }} dir="ltr">
        {sbom.components.filter(x => ['react','react-dom','dexie','firebase','@capacitor/core','@capacitor/android'].includes(x.name))
          .map(x => <div key={x.name}>{x.name}@{x.version} · {x.license}</div>)}
      </div>}
      <div className="row wrap mt">
        <button className="btn" onClick={async () => { const s2 = await loadSbom(); c.showToast(verifySbom(s2) ? '✓ ' + L.sbomVerifyOk : '✗ ' + L.sbomVerifyBad); }}>
          <Icon name="check" />{L.sbom}</button>
        <button className="btn" onClick={async () => {
          const s2 = await loadSbom();
          download('theke-daar-khata-sbom.json', JSON.stringify(s2, null, 2), 'application/json');
        }}><Icon name="download" />{L.sbomDownload}</button>
      </div>
      <h3 className="mt">{L.healthTitle}</h3>
      <p className="small muted">{L.healthHint}</p>
      {isFlagEnabled(flagByKey('app-health'), state.settings.featureFlags, deviceBucketId(), today())
        ? (() => {
            const h = healthSummary(readHealth(), APP_VERSION);
            const chip = h.status === 'green' ? 'chip-green' : h.status === 'amber' ? 'chip-amber'
              : h.status === 'red' ? 'chip-red' : 'chip-amber';
            const label = h.status === 'green' ? L.healthOk : h.status === 'amber' ? L.healthWarn
              : h.status === 'red' ? L.healthBad : L.healthNone;
            return (<div>
              <p className="small"><span className={'chip ' + chip}>{label}</span>{' '}
                <span className="num">v{APP_VERSION}</span></p>
              <p className="small num">{L.healthOpens}: {h.opens} · {L.healthErrors}: {h.errors}
                {h.openMedianMs !== null && <> · {L.healthOpenTime}: {(h.openMedianMs / 1000).toFixed(1)} {L.secShort}</>}</p>
              <p className="small num">{L.healthUpdate}: ✓{h.updateOk} ✗{h.updateFail} · {L.healthSync}: ✓{h.syncOk} ✗{h.syncFail}</p>
              <p className="small num">{L.healthBudget}: {Math.round(h.budgetLeftPct)}%</p>
              <p className="small muted">{L.healthBudgetRule}</p>
              <button className="btn btn-sm" disabled={c.role !== 'owner'}
                onClick={() => { clearHealth(); c.showToast('✓ ' + L.healthClear); }}>{L.healthClear}</button>
            </div>);
          })()
        : <p className="small"><span className="chip chip-amber">{L.flagHereOff}</span></p>}
    </div>
  );
}

function Settings(c: Ctx) {
  const { state, L, update } = c;
  const [pin, setPin] = useState(''); const [tplKey, setTplKey] = useState<TemplateKey>('owner');
  const [tplLang, setTplLang] = useState<MsgLang>('roman');
  const sync = syncStatus(state.settings.supabaseUrl, state.settings.supabaseAnonKey, state.pendingChanges, state.lastSyncAt);
  const [rolePin, setRolePin] = useState(''); const [pinRole, setPinRole] = useState<Role>('munshi');
  const [backups, setBackups] = useState<{ key: string; at: string }[]>([]);
  const [syncBusy, setSyncBusy] = useState(false);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [backupPw, setBackupPw] = useState('');
  const [updateMsg, setUpdateMsg] = useState('');
  useEffect(() => { listAutoBackups().then(setBackups); }, []);
  const platform = currentPlatform();
  return (
    <div>
      <h2 className="section-title"><Icon name="settings" size={26} />{L.settings}</h2>
      <OwnerCard {...c} />
      <GmailCard {...c} />
      <div className="card mb"><h3><Icon name="download" />{L.appUpdate}</h3>
        <p style={{ fontSize: 20 }}>{L.appVersion}: <b className="num" style={{ fontSize: 26 }}>v{APP_VERSION}</b>
          {c.updateInfo?.version && c.updateInfo.status === 'latest' && <> · <span className="chip chip-green">{L.upToDate}</span></>}
          {c.updateInfo?.status === 'update' && <> · <span className="chip chip-amber">{L.updateAvailable} — <span className="num">v{c.updateInfo.version}</span></span></>}
        </p>
        {platform === 'web' && c.updateInfo?.status !== 'update' && <p className="small muted">{L.upToDate} ✓</p>}
        <p className="small muted">{platform === 'windows' ? L.firstInstallGuidePc : L.firstInstallGuide}</p>
        {updateMsg && <p className="small" role="status">{updateMsg}</p>}
        <div className="row wrap">
          {c.updateInfo?.status === 'update' && <UpdateButton info={c.updateInfo} L={L} showToast={c.showToast} applyUpdateInfo={c.applyUpdateInfo} />}
          <button className="btn btn-primary" disabled={updateChecking} onClick={async () => {
            if (updateChecking) return;
            setUpdateChecking(true); setUpdateMsg(L.checkingUpdate);
            const info = await checkForUpdate(platform);
            if (info.status !== 'unknown') c.applyUpdateInfo(info);
            setUpdateChecking(false);
            setUpdateMsg(info.status === 'update' ? `${L.updateAvailable} — v${info.version}`
              : info.status === 'latest' ? `✓ ${L.upToDate} — v${APP_VERSION}` : `✗ ${L.updateCheckFailed}`);
          }}><Icon name="download" />{updateChecking ? L.checkingUpdate : L.updateCheck}</button>
        </div>
        <p className="small muted">{L.updateDataSafe}</p>
        <p className="small muted">{platform === 'windows' ? L.pcGuideNote : L.playProtectNote}</p>
      </div>
      <div className="card mb security-card"><h3><Icon name="lock" />{L.security}</h3>
        <ul className="security-list">
          <li>{L.securityDataLocal}</li>
          <li>{L.securityPermissions}</li>
          <li>{L.securityPin}</li>
          <li>{L.securityBackup}</li>
          <li>{L.securityUpdate}</li>
          <li>{L.securityBackupOff}</li>
        </ul>
      </div>
      <div className="card mb"><h3>{L.profile}</h3>
        <label className="f">{L.businessName}</label>
        <input className="input" value={state.profile.businessName} onChange={e => update(s => { s.profile.businessName = e.target.value; s.demo = false; })} />
        <label className="f">{L.phone}</label>
        <input className="input num" value={state.profile.phone} onChange={e => update(s => { s.profile.phone = e.target.value; })} />
        <label className="f">{L.address}</label>
        <input className="input" value={state.profile.address} onChange={e => update(s => { s.profile.address = e.target.value; }, 'profile')} />
        <label className="f">{L.logo}</label>
        <div className="row wrap">
          {state.profile.logo && <img className="thumb" src={state.profile.logo} alt={L.logo} />}
          <input className="input grow" type="file" accept="image/*" disabled={c.role !== 'owner'} onChange={e => {
            const f = e.target.files?.[0]; if (!f) return;
            const r = new FileReader();
            r.onload = () => update(s => { s.profile.logo = String(r.result); }, 'profile');
            r.readAsDataURL(f);
          }} />
        </div>
      </div>
      <div className="card mb"><h3>{L.language} / {L.darkMode}</h3>
        <div className="row wrap">
          <button className={'btn' + (state.settings.lang === 'ur' ? ' btn-primary' : '')} onClick={() => update(s => { s.settings.lang = 'ur'; }, 'ui-pref')}>اردو (RTL)</button>
          <button className={'btn' + (state.settings.lang === 'en' ? ' btn-primary' : '')} onClick={() => update(s => { s.settings.lang = 'en'; }, 'ui-pref')}>English</button>
          <button className="btn" onClick={() => update(s => { s.settings.dark = !s.settings.dark; }, 'ui-pref')}><><Icon name={state.settings.dark ? 'sun' : 'moon'} />{state.settings.dark ? 'Light' : L.darkMode}</></button>
        </div>
        <div className="row wrap mt">
          <button className={'btn' + (state.settings.largeText ? ' btn-primary' : '')}
            onClick={() => update(s => { s.settings.largeText = !s.settings.largeText; }, 'ui-pref')}>A+ {L.largeText}</button>
          <button className={'btn' + (state.settings.highContrast ? ' btn-primary' : '')}
            onClick={() => update(s => { s.settings.highContrast = !s.settings.highContrast; }, 'ui-pref')}><Icon name="eye" />{L.highContrast}</button>
          {'Notification' in window && Notification.permission !== 'granted' && (
            <button className="btn" onClick={async () => {
              const perm = await Notification.requestPermission();
              c.showToast(perm === 'granted' ? '✓' : '✗');
            }}><Icon name="bell" />{L.notifications}</button>)}
        </div>
        <label className="f">Owner {L.installment} reminder ({L.date}) — 7 / 15</label>
        <select className="input" value={state.settings.reminderDays} onChange={e => update(s => { s.settings.reminderDays = Number(e.target.value); })}>
          <option value={7}>7</option><option value={15}>15</option></select>
      </div>
      <div className="card mb"><h3><Icon name="wallet" />{L.payRules}</h3>
        <div className="grid2">
          <div><label className="f">{L.weekStart}</label><select className="input" value={state.settings.payRules.weekStart}
            onChange={e => update(s => { s.settings.payRules.weekStart = e.target.value as 'sat' | 'mon'; }, 'settings')}>
            <option value="sat">{L.weekSat}</option><option value="mon">{L.weekMon}</option></select></div>
          <div><label className="f">{L.otMultiplier}</label><select className="input" value={state.settings.payRules.otMultiplier}
            onChange={e => update(s => { s.settings.payRules.otMultiplier = Number(e.target.value); }, 'settings')}>
            <option value={1}>1×</option><option value={1.5}>1.5×</option><option value={2}>2×</option></select></div>
          <div><label className="f">{L.lowStockQty}</label><input className="input num" type="number" value={state.settings.payRules.lowStockQty}
            onChange={e => update(s => { s.settings.payRules.lowStockQty = num(e.target.value); }, 'settings')} /></div>
        </div>
        <div className="row wrap mt">
          {([['leavePaid', L.leavePaid], ['holidayPaid', L.holidayPaid], ['weeklyOffPaid', L.weeklyOffPaid]] as const).map(([k, label]) => (
            <label key={k} className="row" style={{ minHeight: 48 }}>
              <input type="checkbox" style={{ width: 26, height: 26 }} checked={state.settings.payRules[k]}
                onChange={e => update(s => { s.settings.payRules[k] = e.target.checked; }, 'settings')} />
              {label}</label>
          ))}
        </div>
        <p className="small muted">OT: {L.dailyRate} ÷ 8 × {state.settings.payRules.otMultiplier} · {L.double}: 2× {L.dailyRate}</p>
      </div>
      <div className="card mb"><h3><Icon name="lock" />PIN</h3>
        <p className="small muted">{state.settings.pinHash ? 'PIN ✓ (hashed)' : L.pinSet}</p>
        <div className="row wrap">
          <input className="input num" style={{ maxWidth: 180 }} inputMode="numeric" maxLength={4} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="1234" />
          <button className="btn btn-primary" disabled={pin.length !== 4} onClick={async () => { const h = await hashPinSecure(pin); update(s => { s.settings.pinHash = h; s.settings.rolePins.owner = h; }, 'pin-set', 'PIN set/changed'); c.setUnlocked(true); setPin(''); c.showToast('✓ PIN'); }}>{L.save}</button>
          {state.settings.pinHash && <button className="btn" onClick={() => c.setUnlocked(false)}>{L.lock}</button>}
          {state.settings.pinHash && <button className="btn" onClick={() => update(s => { s.settings.pinHash = ''; }, 'pin-remove', 'PIN removed')}>{L.cancel} PIN</button>}
        </div>
      </div>
      <HifazatCard {...c} />
      <div className="card mb"><h3><Icon name="user" />{L.role}: {c.role === 'owner' ? L.ownerRole : c.role === 'munshi' ? L.munshi : L.viewer}</h3>
        <p className="small muted">{L.ownerRole} · {L.munshi}: + {L.addPayment} / {L.attendance} · {L.viewer}: {L.ledger}</p>
        <div className="row wrap">
          {(['owner', 'munshi', 'viewer'] as Role[]).map(r => (
            <button key={r} className={'btn btn-sm' + (c.role === r ? ' btn-primary' : '')} onClick={async () => {
              const pinHash = state.settings.rolePins[r] || (r === 'owner' ? state.settings.pinHash : '');
              if (pinHash && r !== c.role) {
                if (pinLockRemainingMs(loadPinLock()) > 0) { c.showToast(L.pinLocked); return; }
                const entered = prompt((r === 'owner' ? L.ownerRole : r === 'munshi' ? L.munshi : L.viewer) + ' — ' + L.pinEnter) ?? '';
                const v = await verifyPin(entered, pinHash);
                if (!v.ok) { savePinLock(registerPinFailure(loadPinLock())); c.showToast(L.wrongPin); return; }
                clearPinLock();
                if (v.needsUpgrade) { const h = await hashPinSecure(entered); update(s2 => { s2.settings.rolePins[r] = h; if (r === 'owner') s2.settings.pinHash = h; }, 'role-pin', r + ' PIN upgraded (PBKDF2)'); }
              }
              update(() => {}, 'role-switch', `${c.role} → ${r}`);
              c.setRole(r); c.showToast(r === 'owner' ? L.ownerRole : r === 'munshi' ? L.munshi : L.viewer);
            }}>{r === 'owner' ? L.ownerRole : r === 'munshi' ? L.munshi : L.viewer}</button>))}
        </div>
        {c.role === 'owner' && <div className="row wrap mt">
          <select className="input" style={{ maxWidth: 220 }} value={pinRole} onChange={e => setPinRole(e.target.value as Role)}>
            <option value="owner">{L.ownerRole}</option><option value="munshi">{L.munshi}</option><option value="viewer">{L.viewer}</option>
          </select>
          <input className="input num" style={{ maxWidth: 160 }} inputMode="numeric" maxLength={4} value={rolePin}
            onChange={e => setRolePin(e.target.value.replace(/\D/g, ''))} placeholder="PIN 1234" />
          <button className="btn btn-primary" disabled={rolePin.length !== 4} onClick={async () => {
            if (pinRole !== 'owner' && !state.settings.rolePins.owner && !state.settings.pinHash) {
              c.showToast( L.ownerRole + ' PIN pehle lagayein / Set the owner PIN first'); return;
            }
            const h = await hashPinSecure(rolePin);
            update(s => { s.settings.rolePins[pinRole] = h; if (pinRole === 'owner') s.settings.pinHash = h; }, 'role-pin', pinRole);
            setRolePin(''); c.showToast('✓ PIN ' + pinRole);
          }}>{L.save} PIN</button>
          <button className="btn" onClick={() => update(s => { s.settings.rolePins[pinRole] = ''; if (pinRole === 'owner') s.settings.pinHash = ''; }, 'role-pin', pinRole + ' PIN removed')}>{L.cancel} PIN</button>
          <span className="small muted">{(['owner','munshi','viewer'] as Role[]).map(r => `${r}: ${state.settings.rolePins[r] ? 'PIN ✓' : '—'}`).join(' · ')}</span>
        </div>}
      </div>
      <div className="card mb"><h3>{L.templates}</h3>
        <div className="row wrap mb">
          {(['owner', 'mistri', 'worker', 'supplier'] as TemplateKey[]).map(k => (
            <button key={k} className={'btn btn-sm' + (tplKey === k ? ' btn-primary' : '')} onClick={() => setTplKey(k)}>{L[k]}</button>))}
          {(['roman', 'ur', 'en'] as MsgLang[]).map(k => (
            <button key={k} className={'btn btn-sm' + (tplLang === k ? ' btn-accent' : '')} onClick={() => setTplLang(k)}>{k === 'ur' ? 'اردو' : k === 'roman' ? 'Roman' : 'English'}</button>))}
        </div>
        <textarea className="input" rows={7} value={state.settings.templates[tplKey][tplLang]}
          onChange={e => update(s => { s.settings.templates[tplKey][tplLang] = e.target.value; })} />
        <p className="small muted num">{'{name} {amount} {date} {contract_total} {received} {remaining} {full_days} {half_days} {earned} {paid} {balance} {rate} {advance} {bought} {contractor_name} {owner_name} {owner_email}'}</p>
      </div>
      <div className="card mb"><h3>{L.backup} / {L.restore}</h3>
        <p className="small muted">{L.securityBackup}</p>
        <div className="row wrap">
          <button className="btn btn-primary" onClick={() => { if (confirm(L.backupWarning)) (() => { const env = makeBackupEnvelope(sanitizeStateForExport(state)); const v = verifyBackupData(JSON.parse(JSON.stringify(env))); if (!v.ok) { c.showToast('✗ Backup verify nahi hua — dobara koshish karein'); return; } download('theke-daar-khata-backup.json', JSON.stringify(env, null, 2), 'application/json'); c.success('✓ Backup verify ho gaya — ' + v.summary.workers + ' bande, ' + v.summary.sites + ' site'); })(); }}><Icon name="download" />JSON {L.backup}</button>
          <input className="input" style={{ maxWidth: 260 }} type="password" value={backupPw}
            onChange={e => setBackupPw(e.target.value)} placeholder={L.backupPassword} aria-label={L.backupPassword} />
          <button className="btn btn-accent" onClick={async () => {
            if (backupPw.length < 6) { c.showToast(L.backupPasswordShort); return; }
            const env = await encryptBackup(state, backupPw);
            download('theke-daar-khata-backup-locked.json', JSON.stringify(env, null, 2), 'application/json');
            setBackupPw(''); c.success('✓ ' + L.backupEncrypted);
          }}><Icon name="lock" />{L.backupEncrypted}</button>
          <label className="btn" style={{ display: 'inline-flex', alignItems: 'center' }}><Icon name="upload" />{L.restore}
            <input type="file" accept="application/json" style={{ display: 'none' }} onChange={e => {
              const f = e.target.files?.[0]; if (!f) return;
              f.text().then(async txt => { try {
                let parsed = JSON.parse(txt) as AppState;
                if (isEncryptedBackup(parsed)) {
                  const pw = prompt(L.backupPasswordAsk) ?? '';
                  const opened = await decryptBackup(parsed, pw);
                  if (!opened) { c.showToast(L.backupPasswordWrong); return; }
                  parsed = opened;
                }
                const v = verifyBackupData(parsed);
                if (!v.ok || !v.state) { c.showToast('✗ Backup kharab hai — asal hisaab mehfooz hai. ' + (v.errors[0] ?? '')); return; }
                if (!confirm('Backup verify ho gaya: ' + v.summary.workers + ' bande, ' + v.summary.sites + ' site, haazri ' + v.summary.attendance + '. Restore karein?')) return;
                // Backup mein secrets nahi hote — is device ke PIN/token mehfooz rakho.
                const merged = mergeRestoredSecrets(state, normalizeState(v.state));
                update(s => Object.assign(s, merged), 'restore', 'JSON backup restored'); c.showToast('✓ ' + L.restore); }
                catch { c.showToast('✗ JSON'); } });
            }} /></label>
          <button className="btn btn-accent" onClick={() => { saveExcel(state); c.showToast('✓ ' + L.excelSaved); }}><Icon name="download" />{L.excelSave}</button>
          <label className="btn" style={{ display: 'inline-flex', alignItems: 'center' }}><Icon name="upload" />{L.excelImport}
            <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style={{ display: 'none' }} onChange={e => {
              const f = e.target.files?.[0]; if (!f) return;
              f.arrayBuffer().then(async buf => {
                const restored = await parseExcelRestore(new Uint8Array(buf));
                if (!restored || !confirm(L.restore + ' — Excel?')) { if (!restored) c.showToast('✗ ' + L.excelBad); return; }
                const merged = mergeRestoredSecrets(state, restored);
                update(s2 => Object.assign(s2, merged), 'restore', 'Excel backup restored');
                c.showToast('✓ ' + L.restore);
              }).catch(() => c.showToast('✗ ' + L.excelBad));
            }} /></label>
          <button className="btn" onClick={() => { if (confirm('Demo?')) { const d = demoState(); d.settings = state.settings; d.appOwner = state.appOwner; update(s => Object.assign(s, d), 'demo-seed', 'Demo data reloaded'); } }}>Demo data</button>
          <button className="btn btn-danger" onClick={() => { if (confirm(L.clearDemo + '?')) { const e = emptyState(); e.settings = state.settings; e.appOwner = state.appOwner; update(s => Object.assign(s, e), 'clear', 'All data cleared'); c.setSiteId(''); } }}>{L.clearDemo}</button>
        </div>
        <h3 className="mt"><Icon name="database" />{L.autoBackup}</h3>
        {backups.length ? backups.map(b => (
          <div key={b.key} className="row wrap mb"><span className="grow num">{b.key.replace('auto-backup-', '')} · {pkStamp(b.at).slice(11, 16)}</span>
            <button className="btn btn-sm" disabled={c.role !== 'owner'} onClick={async () => {
              const restored = await loadAutoBackup(b.key);
              if (restored && confirm(L.restore + ' ' + b.key + '?')) {
                update(s => Object.assign(s, mergeRestoredSecrets(state, normalizeState(restored))), 'auto-backup-restore', b.key);
                c.success('✓ ' + L.restore);
              }
            }}>{L.restore}</button></div>
        )) : <p className="muted small">{L.empty}</p>}
      </div>
      <div className="card mb"><h3><Icon name="cloud" />Supabase / WhatsApp API</h3>
        <p className="small">{sync.message} <span className="chip chip-amber">{L.pending}: {sync.pendingChanges}</span></p>
        <label className="f">Supabase URL</label>
        <input className="input num" value={state.settings.supabaseUrl} onChange={e => update(s => { s.settings.supabaseUrl = e.target.value; })} placeholder="https://xxxx.supabase.co" />
        <label className="f">Supabase anon key</label>
        <input className="input num" type="password" value={state.settings.supabaseAnonKey} onChange={e => update(s => { s.settings.supabaseAnonKey = e.target.value; })} />
        <div className="row wrap mt">
          <button className="btn btn-primary" disabled={syncBusy || c.role !== 'owner'} onClick={async () => {
            setSyncBusy(true);
            const res = await supabaseSync(state);
            setSyncBusy(false);
            if (res.ok && res.direction === 'pull' && res.state) {
              const pulled = mergeRestoredSecrets(state, normalizeState(res.state));
              update(s => { Object.assign(s, pulled); s.pendingChanges = 0; s.lastSyncAt = new Date().toISOString(); }, 'sync', 'Supabase pull');
            } else if (res.ok) {
              update(s => { s.pendingChanges = 0; s.lastSyncAt = new Date().toISOString(); }, 'sync', 'Supabase ' + (res.direction ?? ''));
            }
            c.showToast((res.ok ? '✓ ' : '✗ ') + res.message);
          }}><Icon name="cloud" />{L.syncNow}</button>
          {state.lastSyncAt && <span className="small muted num">{pkStamp(state.lastSyncAt)}</span>}
        </div>
        <label className="f">{L.whatsappMode}</label>
        <div className="row wrap">
          <button className={'btn btn-sm' + (state.settings.whatsappMode === 'A' ? ' btn-primary' : '')}
            onClick={() => update(s => { s.settings.whatsappMode = 'A'; }, 'settings')}>{L.modeA}</button>
          <button className={'btn btn-sm' + (state.settings.whatsappMode === 'B' ? ' btn-accent' : '')}
            onClick={() => update(s => { s.settings.whatsappMode = 'B'; }, 'settings')}>{L.modeB}</button>
        </div>
        <label className="f">WhatsApp Business Cloud API token</label>
        <input className="input num" type="password" value={state.settings.whatsappApiToken} onChange={e => update(s => { s.settings.whatsappApiToken = e.target.value; }, 'settings')} />
        <label className="f">WhatsApp phone-number-id</label>
        <input className="input num" value={state.settings.whatsappPhoneNumberId} onChange={e => update(s => { s.settings.whatsappPhoneNumberId = e.target.value; }, 'settings')} />
        <p className="small muted">Mode A (wa.me queue) default hai. Mode B sirf aapke apne Meta token + phone-number-id se chalta hai; token na ho to message nahi bheja jata aur jhooti "sent" report nahi banti. Koi unofficial WhatsApp automation istemal nahi hoti.</p>
      </div>
    </div>
  );
}
