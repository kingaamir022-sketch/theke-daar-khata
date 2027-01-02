export type Lang = 'ur' | 'en';
export type Role = 'owner' | 'munshi' | 'viewer';
export const EXPENSE_CATEGORIES = ['Cement','Steel','Sand','Bricks','Transport','Tea/Food','Other'] as const;
export type MsgLang = 'ur' | 'roman' | 'en';
export type WorkerType = 'mistri' | 'mazdoor' | 'helper' | 'supplier';
export type AttStatus = 'full' | 'half' | 'absent' | 'overtime' | 'fraction' | 'leave' | 'holiday' | 'weeklyoff' | 'double';
export interface Owner { id: string; name: string; phone: string; address: string; notes: string; lang: MsgLang;
  /** Soft-removed (Banda Hatayein): hidden from lists, ALL history/balance preserved, restorable. Never hard-deleted. */
  archived?: boolean; archivedAt?: string }
export interface Project {
  id: string; name: string; ownerId: string; contractAmount: number; startDate: string; status: 'active' | 'completed'; notes: string;
  /** Retention withheld from owner progress payments, % (0 = OFF, default). Released on completion. */
  retentionPct?: number; retentionReleased?: number;
  /** Contract qism: 'total' kul raqam (default/purana), 'daily' malik se roz dihaadi rate par. */
  contractType?: 'total' | 'daily'; ownerDailyRate?: number;
  /** BOQ budgets per site (0 = no budget set). */
  budgetLabor?: number; budgetMaterial?: number; budgetOther?: number;
  /** Duplicate site merge ho gayi — list mein nahi dikhti, record mehfooz. */
  archived?: boolean;
}
export interface Worker {
  id: string; name: string; phone: string; type: WorkerType; projectId: string;
  kind: 'daily' | 'contract'; dailyRate: number; overtimeHourRate?: number;
  contractTotal?: number; contractDesc?: string; cnic?: string; notes?: string; lang: MsgLang;
  /** Soft-removed (Banda Hatayein): hidden from lists/attendance/queue/pay run, history preserved, restorable. */
  archived?: boolean; archivedAt?: string;
  /** User confirm: ek naam ke do asal bande, alag rakho — duplicate merge nahi chhedega. */
  duplicateOk?: boolean;
  /** Ek hi banda, kai sites (v1.8.3): har site mein alag record/khata/rate,
   *  lekin personId ek hi — pehchan ek, data har site ka alag, mix kabhi nahi. */
  personId?: string;
}
export interface RateHistory { id: string; workerId: string; rate: number; effectiveFrom: string }
export interface Attendance {
  id: string; workerId: string; projectId: string; date: string; status: AttStatus;
  fraction?: number; overtimeHours?: number; overtimeHourRate?: number;
  rateUsed: number; amount: number; note?: string;
  /** Badli banda (substitute) — MAZDOOR/HELPER only: who actually went that day
   *  in this person's place (e.g. his son). Empty = the person himself (default).
   *  The dihaadi, rate and balance ALWAYS stay in this person's khata; the
   *  substitute gets no account of his own. Never sent in WhatsApp messages. */
  substituteName?: string;
  /** Gair haazir/chuti ki wajah (v1.8.8, user order): nayi absent/leave par lazmi.
   *  Purani absent entries baghair wajah ke waisi hi rehti hain. */
  absentReason?: string;
  /** Voided (removed by mistake-correction) — record stays visible, excluded from all totals. Never hard-deleted. */
  voided?: boolean;
}
export interface OwnerPayment { id: string; projectId: string; ownerId: string; date: string; amount: number; method: string; note: string; voided: boolean; photo?: string }
export interface WorkerPayment { id: string; workerId: string; projectId: string; date: string; amount: number; type: 'advance' | 'weekly' | 'final' | 'payment'; note: string; voided: boolean; payRunId?: string; method?: string }
/** Weekly Pay Run (Hafta): review → approve → pays. Approval locks those days (never paid twice). */
export interface PayRunLine { workerId: string; earned: number; advanceRecovered: number; net: number; paymentId?: string }
export interface PayRun {
  id: string; projectId: string; from: string; to: string; weekStart: 'sat' | 'mon';
  status: 'draft' | 'approved'; lines: PayRunLine[]; createdAt: string; approvedAt?: string;
}
/** Piece-rate / Naap work: measured quantity × unit rate adds to earned. */
export interface NaapEntry { id: string; workerId: string; projectId: string; date: string; description: string; unit: string; qty: number; unitRate: number; amount: number; voided: boolean }
/** Material stock per site: in = received, out = consumed. */
export interface StockEntry { id: string; projectId: string; date: string; category: string; item: string; qty: number; unit: string; unitRate: number; direction: 'in' | 'out'; note: string; voided: boolean }
/** Pay rules (world-best formula, all OFF/neutral by default — user chooses). */
export interface PayRules {
  weekStart: 'sat' | 'mon'; otMultiplier: number;
  leavePaid: boolean; holidayPaid: boolean; weeklyOffPaid: boolean; lowStockQty: number;
}
/**
 * Mushtarka kharcha (v1.7.8, user order): mushtarka cheez par lage paisay
 * ALAG likhe jate hain — na kisi member ke khate/baqaya mein, na malik ke
 * mila/baqaya mein. Kaam khatam ho to isi list/total se hisaab hota hai.
 */
export interface SharedExpense { id: string; projectId: string; date: string; item: string; amount: number; note: string; photo?: string; voided: boolean }
export interface Expense { id: string; projectId: string; date: string; category: string; amount: number; supplierId?: string; note: string; voided: boolean; photo?: string }
export interface Variation { id: string; projectId: string; date: string; description: string; amount: number; voided: boolean }
export interface Installment { id: string; projectId: string; label: string; amount: number; dueDate: string; paid: boolean; voided?: boolean }
export interface MessageLog { id: string; personId: string; personName: string; phone: string; text: string; status: 'sent' | 'skipped' | 'copied' | 'sms' | 'failed' | 'scheduled'; at: string }
export interface SitePhoto { id: string; projectId: string; date: string; caption: string; photo: string }
export interface QuotationItem { description: string; qty: number; rate: number }
export interface Quotation { id: string; date: string; clientName: string; clientPhone: string; siteName: string; items: QuotationItem[]; discount: number; notes: string; voided: boolean }
export interface ScheduledMessage { id: string; personId: string; personName: string; phone: string; text: string; sendAt: string; status: 'scheduled' | 'done' | 'cancelled' }
/** App ka Owner account (malik/site-owner se alag): naam + Gmail, role Owner.
 *  Local app hai, server nahi — Gmail sirf pehchan hai, password kabhi nahi manga jata. */
export interface AppOwner { name: string; email: string }
export const DEFAULT_APP_OWNER: AppOwner = { name: 'Muhammad Aamir', email: 'kingaamir022@gmail.com' };
export interface AuditEntry { id: string; at: string; action: string; detail: string; oldValue?: string; newValue?: string;
  /** Kis ne kiya: "Owner (kingaamir022@gmail.com)" / "Munshi" / "Viewer". Purani entries mein nahi hota. */
  actor?: string;
  /** Hash-chain (v1.8.6): prevHash purani entry ka hash, hash is entry ka
   *  SHA-256 — chhup kar tabdeeli check par pakri jati hai. */
  prevHash?: string; hash?: string }
/** Owner approval (v1.8.0): munshi guzri tareekh mein ya pehle se lagi
 *  haazri badalna chahe to pehle owner accept kare, tab lage. Request
 *  state mein rehti hai is liye Gmail sync se owner ke mobile par
 *  khud aa jati hai. Owner khud change kare to approval nahi mangta. */
export interface ApprovalItem {
  workerId: string; workerName: string; projectId: string; date: string;
  oldStatus?: AttStatus; oldAmount?: number;
  newStatus?: AttStatus; fraction?: number; overtimeHours?: number;
  note?: string; substituteName?: string; absentReason?: string; voidIt?: boolean;
}
export interface ApprovalRequest {
  id: string; kind: 'attendance'; items: ApprovalItem[];
  requestedBy: string; requestedAt: string;
  status: 'pending' | 'approved' | 'rejected';
  decidedAt?: string; decidedBy?: string;
}
export interface Settlement { id: string; workerId: string; from: string; to: string; closedAt: string; unlocked: boolean }
export type TemplateKey = 'owner' | 'mistri' | 'worker' | 'supplier';
export interface AppState {
  version: number; demo: boolean; pendingChanges: number;
  profile: { businessName: string; phone: string; address: string; logo?: string };
  /** App Owner account — nayi install par default Muhammad Aamir / kingaamir022@gmail.com. */
  appOwner: AppOwner;
  updatedAt?: string; lastSyncAt?: string; lastBackupAt?: string;
  ownerReminderLast?: Record<string, string>;
  settings: {
    lang: Lang; dark: boolean; pinHash: string; reminderDays: number;
    whatsappApiToken: string; whatsappPhoneNumberId: string; whatsappMode: 'A' | 'B';
    supabaseUrl: string; supabaseAnonKey: string;
    largeText: boolean; highContrast: boolean;
    payRules: PayRules;
    rolePins: Record<Role, string>;
    /** Device unlock (ungli/chehra/device PIN) — SIRF is device ki
     *  credential, backup/sync mein kabhi nahi jati. */
    deviceUnlock?: { credentialId: string; role: Role; createdAt: string } | null;
    /** Rok switch (kill switch, owner): sync aur/ya WhatsApp auto-send
     *  band. Label saaf, audit mein record hota hai. */
    killSync?: boolean; killWhatsappAuto?: boolean;
    /** Feature flags (v1.8.7): naya feature % ke hisaab se, kill
     *  switch se foran band. Setting sync se doosri device par jati
     *  hai; server nahi hai, yahi hadd hai. */
    featureFlags?: Record<string, { percent?: number; killed?: boolean }>;
    templates: Record<TemplateKey, Record<MsgLang, string>>;
  };
  owners: Owner[]; projects: Project[]; workers: Worker[]; rateHistory: RateHistory[];
  attendance: Attendance[]; ownerPayments: OwnerPayment[]; workerPayments: WorkerPayment[];
  expenses: Expense[]; variations: Variation[]; installments: Installment[];
  messageLog: MessageLog[]; audit: AuditEntry[]; settlements: Settlement[];
  sitePhotos: SitePhoto[]; quotations: Quotation[]; scheduledMessages: ScheduledMessage[];
  payRuns: PayRun[]; naapEntries: NaapEntry[]; stockEntries: StockEntry[]; sharedExpenses: SharedExpense[];
  approvalRequests: ApprovalRequest[];
}
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
/**
 * Pakistan date — hamesha Asia/Karachi (PKT, UTC+5), device ki timezone/date
 * kuch bhi ho (PC ya mobile). Attendance, dashboard "aaj", payment form
 * defaults — sab isi se chalte hain.
 */
export const PK_TZ = 'Asia/Karachi';
const pkDateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: PK_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const pkStampFmt = new Intl.DateTimeFormat('en-CA', { timeZone: PK_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Kisi bhi instant ki Pakistan date (YYYY-MM-DD). */
export const pkDateOf = (when: Date | string): string => pkDateFmt.format(typeof when === 'string' ? new Date(when) : when);
/** Aaj ki Pakistan date (YYYY-MM-DD) — device timezone se azad. */
export const pkToday = (now: Date = new Date()): string => pkDateOf(now);
/** ISO timestamp ko Pakistan date+time mein dikhao: "2026-12-17 01:30". */
export const pkStamp = (iso: string): string => {
  const parts = Object.fromEntries(pkStampFmt.formatToParts(new Date(iso)).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
};
export const today = () => pkToday();
