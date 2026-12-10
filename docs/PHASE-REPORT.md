# Theke Daar Khata — Phase-wise Report

Audit date: 2026-12-09. Order followed strictly: Phase 1 finished and verified
before Phase 2 was touched; Phase 2 before Phase 3. No spec rule was changed.
Verification = unit tests (vitest) + production build + exercising the running
app headlessly (Chromium, 360px and 1280px) with the demo seed
(1 malik, 1 site Rs 15,00,000, 1 mistri Rs 1,500/day, 2 mazdoor Rs 1,000/day).

Test counts recorded after each phase's fixes:
- After Phase 1: **32/32 tests pass**, production build passes.
- After Phase 2: **32/32 tests pass**, production build passes.
- After Phase 3: **32/32 tests pass**, production build passes.

---

## Phase 1 — MVP (spec §10)

| Item | Status | How verified |
|---|---|---|
| Auth / PIN (hashed) | Done | PIN set/change/remove/lock in Settings; SHA-256 hash (`hashPin`), never stored plain; role PIN screen on load when a PIN exists. |
| Projects / sites | Done | Add site (owner, contract amount, status, start date, notes — start date + notes added in this audit); site chips; site dashboard in Paisa (contract, variations, total, received, remaining, labor, material, profit, progress bar). Exercised in app: Demo Ghar Rs 15,00,000 / received Rs 3,00,000 / remaining Rs 12,00,000. |
| Owner payments | Done | Date, amount, Cash/Bank/Easypaisa/JazzCash, note, bill photo; void-never-delete with undo. Totals auto-calculated from records. |
| Workers, manual rates + rate history | Done | Mistri/Mazdoor/Helper/Supplier; rate never auto-changes; change "from today" or "from chosen date" with history list; CNIC field added (add + ledger edit); name/phone/message-language now editable in ledger (audit fix). |
| Attendance (default Full Day, Half, auto calc) | Done | Exercised in app: defaults show Rs 1,500 / Rs 1,000; Rashid Half → **Rs 750 instantly**, earned Rs 7,500 → Rs 8,250, balance updated. Full/Half/Absent/Overtime big buttons, fraction 1/3 & 1/4, note, copy-yesterday, mark-all-full, date strip, sticky day total. Audit fixes: day total now counts default-Full workers without a saved record; note saves even without a prior record; overtime hour rate is editable (default rate/8). |
| Worker payments | Done | Advance/Weekly/Final, balance = earned − paid, advance auto-deducts, printable PDF slip (raseed, Urdu). |
| Separate WhatsApp messages (queue mode) | Done | Exercised in app: monthly queue = 5 previews, 4 wa.me links, Bilal (no number) shows "نمبر نہیں ہے" + SMS/Copy/Skip; preview editable; message log searchable. Audit fix: progress now counts **sent** separately from finished (skipping no longer inflates "sent": after 1 skip it read `0/5 sent · 1/5 ✓`). |
| Offline mode | Done | IndexedDB (Dexie) with localStorage/memory fallback, never hangs; online/offline badge; entries persist across reload (verified). Cloud sync honestly shows pending count without Supabase keys (see Blocked). |
| Urdu UI | Done | Urdu RTL default, English toggle, dark mode, Noto Nastaliq/Naskh + Inter, Rs Pakistani grouping (Rs 15,00,000), whole-rupee rounding. Screenshots at 360px + desktop checked visually. |
| PDF slip | Done | Print-to-PDF raseed + per-person statement with Urdu fonts; user text HTML-escaped (audit fix). |

### §12 acceptance checklist
- Mistri 1500: Full = 1500, Half = 750, Absent = 0, instant — **Pass** (unit test + exercised in app).
- Rate change from a chosen date does not change old attendance totals — **Pass** (unit test: stored `rateUsed` wins; new record uses rate in force on that date).
- Entry saved offline appears and syncs when internet returns — **Partly blocked**: offline entry persists locally (verified); cloud sync code is implemented but **blocked on the user's own Supabase project URL + anon key** — without them the app shows pending changes and never fakes a sync.
- Owner message only owner's data; worker message only worker's data — **Pass** (unit test + queue check: owner message contains no worker name).
- Cancelled payment stays visible as "Void", excluded from balances — **Pass** (unit test + UI chip/struck-through).
- "Send to all" progress correct with sent marks — **Pass** (exercised; sent vs finished counts separated in this audit).
- Usable on 360px phone and desktop — **Pass** (screenshots `docs/screenshots/home-360.png`, `haazri-360.png`, `send-360.png`, `home-desktop.png`; sidebar on desktop, bottom nav on mobile).
- Settlement / period close locks editing, owner unlock audit-logged — **Done**.
- Advance > earned: negative red balance "Advance given", warning, never blocks — **Done** (unit test + UI chip).
- Contract (lump-sum) workers: agreed total, description, payments, remaining, no attendance — **Done** (unit test).
- Missing WhatsApp number warning with SMS/Copy/Skip — **Done** (exercised).
- Per-person message language (Urdu/Roman/English) — **Done** (unit test: Bilal gets Urdu template; editable in ledger after this audit).
- Whole-rupee rounding — **Done** (unit tests: half of 999 → 500; 1/3 of 1000 → 333).

Phase 1 gaps fixed in this audit: day-total default-Full counting, attendance
note saving, editable overtime hour rate, queue sent-progress, person
name/phone/language/CNIC editing, owner notes, site start date/notes,
HTML escaping in printed slips/statements.

---

## Phase 2 — Material, reports, backups (spec §10)

| Item | Status | How verified |
|---|---|---|
| Material / supplier | Done | Categories cement/steel/sand/bricks/transport/tea-food/other — now labelled in Urdu too (سیمنٹ، سریا، ریت، اینٹیں، ٹرانسپورٹ، چائے/کھانا، دیگر; audit fix, verified in app dropdown). Per-site expenses, bill photo, supplier bought/paid/remaining + supplier payments, supplier WhatsApp template. Exercised: Demo Cement Store bought Rs 85,000 / paid Rs 0 / remaining Rs 85,000. Audit fix: owner-payment and expense bill photos no longer share one buffer (could misattribute). |
| Expenses | Done | Per site, void-never-delete, included in profit and monthly category breakdown. |
| Profit / loss | Done | Site P/L = received − labor − material/other; multi-site total dashboard on Home + Report. Exercised: profit Rs 2,00,500 on demo site. |
| Bulk send-to-all options | Done | Today's entries / monthly everyone / only balance due / reminders / manual checkboxes; preview + edit; schedule time with due flag, load-to-queue, cancel. |
| Backups | Done | Automatic daily local snapshot (last 7, restorable), manual JSON export/restore (restore now normalizes old backups — audit fix), CSV/Excel export with BOM. |
| Reports | Done | Monthly report with month picker + category breakdown + net (exercised: material Rs 85,000, net shown), per-person statement/ledger, who-owes-whom table, site P/L bars. Audit fix: **Report PDF export** button added (spec: export PDF and Excel). |
| Variations | Done | Extra work increases contract total, shown separately; void supported; unit test (Rs 80,000 variation → contract Rs 15,80,000). |
| Installments | Done | Plan with upcoming/due-soon/overdue, mark paid, reminder lines appended to the owner's own message only. |
| Site progress photos | Done | Per-site gallery with caption/date. |

Phase 2 verification: 32/32 tests, build pass, Report/Money/Settings screens
exercised at 360px (`report-360.png`, `money-360.png`, `settings-360.png`).
Nothing in Phase 2 is blocked.

---

## Phase 3 — Voice, roles, reminders, WhatsApp API, quotation (spec §10)

| Item | Status | How verified |
|---|---|---|
| Voice entry | Done | Web Speech API `ur-PK` mic where supported + typed fallback, same parser ("Rashid ko 2000 diye", peshgi/hazar/lakh/Urdu digits, owner-received). Always a confirmation draft, never auto-saves; honest unavailable message. Exercised in app: typed entry → draft with amount 2000 + confirm button; cancelled, nothing saved. Audit fix: mic Stop button now actually stops recognition. |
| Munshi roles | Done | Owner full; Munshi adds entries/attendance/messages/quotations but cannot edit rates, void, settlements, settings/templates/profile, restore/clear; Viewer read-only. Per-role hashed PINs, role-select lock screen, PIN-prompted switch, switches audit-logged. Exercised: switched to Viewer — clear-demo disabled, all 12 attendance buttons disabled. Audit fixes: header "clear demo" no longer bypasses the role guard; Viewer cannot send/skip in the queue or edit previews; Munshi/Viewer PIN cannot be set before an Owner PIN exists. |
| Installment reminders | Done | In-app reminders card, due-soon/overdue chips, owner balance auto-reminder 7/15 days feeding the reminders queue, last-reminded tracked. Audit fix: browser Notification now also fires automatically (once per session) when permission was already granted and installments are due. |
| WhatsApp Business API | Done (code) / Blocked (live send) | Settings Mode A/B toggle, token + phone-number-id fields, real POST to `graph.facebook.com/v21.0/<id>/messages`; sent only on API success, failures logged `failed` with error — never faked; unit test proves no-credentials → not sent. **Live sending blocked on the user's own Meta WhatsApp Business token + phone-number-id.** Mode A (wa.me queue) remains default; no unofficial automation. |
| Quotation PDF | Done | Client/items qty×rate/discount/notes, saved list with void, print-to-PDF with contractor name/logo/phone, Urdu. Exercised: quotation screen renders at 360px (`quotation-360.png`); totals unit-tested; user text HTML-escaped (audit fix). |
| Supabase sync | Done (code) / Blocked (live) | Real REST push/pull of state snapshot to `app_state` (schema + RLS in `supabase/schema.sql`), last-write-wins, pending count + last-sync shown. **Live sync blocked on the user's own Supabase project URL + anon key**; without keys it honestly reports not-connected. |

Phase 3 verification: 32/32 tests, build pass, voice draft / quotation /
settings / viewer restrictions exercised in the running app.

---

## Remaining blockers (only the user's own accounts/keys)

1. **Supabase project URL + anon key** — to activate/verify live cloud sync
   (schema ready in `supabase/schema.sql`).
2. **Meta WhatsApp Business token + phone-number-id** — to activate/verify
   Mode B automatic sending.
3. **GitHub repo created by the user** — for push/deploy (the Muse GitHub
   App cannot create repositories).

Everything else in Phase 1, Phase 2 and Phase 3 is done and verified.
Run: `npm run dev`, or open the single-file `Theke-Daar-Khata-Test.html`.
