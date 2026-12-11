# Best-Practice Research — Theke Daar Khata

**Date:** 2026-12-10 · **Purpose:** user asked to search the whole world first and rebuild by the best formula.
**Method:** public web research (search results + vendor help pages, Dec 2026). No code changed.
**What the app already has (so it is NOT listed as new):** Full/Half/Absent/Overtime attendance,
manual rates + rate history (old attendance keeps old rate), void-never-delete, per-person ledger
table with running balance + per-row Remove, attendance Edit + Removed-items list with Restore,
weekday with every date, WhatsApp Mode A wa.me queue (per-person, own data only), Mode B Cloud API
settings, installments, variations, quotation, voice entry, roles, audit log, settlement lock,
offline-first IndexedDB, Urdu RTL + English, PDF slip, CSV/JSON backup.
**Standing rules that must never be broken:** manual rates only; old attendance keeps old rate;
void-never-delete; per-person message privacy; no unofficial WhatsApp automation.

## The universal formulas the best apps agree on

**Daily wage (agreed by FastFee, PagarBook, SiteSmartly, Plinthly, Lagat, PipeLine):**
`Earned = (Full days × rate) + (Half days × rate ÷ 2) + (OT hours × OT rate) − Advances − Deductions`
`Net payable = Earned − Advances recovered − Deductions`
OT hourly rate = `daily rate ÷ 8`; OT multiplier is 1.5× in most construction practice,
2× under India's Code on Wages 2019 s.14 (legal minimum there, not Pakistan law — treat as a
choice, not a rule). Paid rest days / weekly off count only if the contractor switches them on.

**Khata / ledger (Khatabook/Vyapar/Hisaab tradition):** one page per person; every entry has
date, what happened, bill/reference, amount in Given/Received column, **running balance after
the entry**. Payments clear the **oldest** unpaid amount first. A mistake is fixed by a new
correcting line, never by overwriting a total — our void + audit already matches this.

**Owner billing (Procore progress billing):**
`Contract sum to date = Original contract + Approved variations`
`This period due = (Work completed to date − Previously billed) − Retention this period`
Retention is typically **5–10%** of each progress payment, released at substantial completion
(and often half at completion, half after a defects period of 6–12 months).

**Payroll cycle (Smart Construction PK, SiteSmartly, SmartMy):** the best cycle is
1) review attendance for the period → 2) check exceptions (unusual OT, absences, corrections)
→ 3) confirm which advances are recovered this time → 4) apply agreed rates → 5) review
totals/outliers → 6) pay + keep a record. Approving a pay run **locks** that period's
attendance so the same day can never be paid twice. Weekly (Hafta, usually Saturday) is the
norm for daily-wage site workers in Pakistan/India; monthly suits only fixed staff.

## Top 10 improvements (ranked by value ÷ effort)

### 1. Weekly Pay Run ("Hafta") — approve, lock, payslip — LARGE
- **Best apps do:** SiteSmartly, PipeLine, SmartMy, Lagat — pick a period (Sat–Fri or Mon–Sun,
  user chooses week start), "Fill from attendance" builds one line per worker
  (days, half days, OT hours, earned, advance to recover, net), owner reviews, approves,
  then pays. Approval locks those attendance days; a later run excludes locked days.
  Each worker gets a wage slip (PDF, Urdu) to sign/thumb.
- **Formula:** per worker `Net = Σ attendance amounts (rateUsed per day) − advance recovered
  (oldest first, never more than net) − deductions`. Paid run is a record, not a recalculation.
- **Conflict:** none — it uses existing void/audit/lock rules; the lock is the existing
  settlement-lock idea applied per pay period.
- **Effort:** large (new screen + lock flags + slip PDF).

### 2. Advance recovery rules — oldest first, capped — SMALL
- **Best apps do:** Khatabook/Hisaab tradition + SmartMy — an advance is recovered from the
  **oldest open advance first**, and recovery in one pay run is capped at the worker's net
  pay for that run (never makes a run negative). Remaining advance carries forward visibly.
- **Formula:** `recover = min(oldest open advance, net pay this run)`; `advance remaining =
  advance − recovered`. Show "Advance given: Rs X" (already) plus "Is haftay kata: Rs Y,
  baqi: Rs Z".
- **Conflict:** none — current rule "advance > earned warns, never blocks" stays; recovery
  is a display/choice at pay time, not an auto-deduction.
- **Effort:** small (logic + pay-run UI).

### 3. Muster Roll / Wage Sheet — printable register + wage slips — MEDIUM
- **Best apps do:** the Indian/Pakistani muster-roll tradition (Forms XVI–XVIII, Punjab
  Contract Labour Rules 1973 s.78) and PipeLine/Lagat — a month grid: workers × dates with
  P / ½ / A / L / H codes, OT hours, totals, plus a wage sheet and one wage slip per worker
  (Form XIX: issue at least a day before disbursement) with signature/thumb line.
- **Formula:** same wage formula as above, printed per worker per period.
- **Conflict:** none — print/PDF only; it is the paper proof that ends disputes.
- **Effort:** medium (print layout + month grid).

### 4. Attendance codes: Leave, Holiday, Weekly Off, Double Shift — SMALL/MEDIUM
- **Best apps do:** PagarBook, PipeLine, mysmartcopilot — codes P / ½ / A / L (leave) /
  H (holiday) / WO (weekly off) / D (double shift = 2 days). Leave and weekly off count
  as a full day **only if switched on** in settings; double shift = 2 × rate.
- **Formula:** `payable days = Full + Half÷2 + Double×2 + (PaidLeave? 1 : 0) + (PaidOff? 1 : 0)`.
- **Conflict:** none if defaults are unpaid (Absent = 0 today). Needs the user's choice
  for which days are paid — ask once, default: Leave unpaid, Sunday/Juma off unpaid,
  Double shift paid 2×.
- **Effort:** small (new statuses + settings toggle).

### 5. Overtime multiplier setting (1× / 1.5× / 2×) — SMALL
- **Best apps do:** SiteSmartly (1.5× default), Indian law (2×), Plinthly (rate÷8) —
  hourly rate is always `daily rate ÷ 8`; the multiplier is a per-worker or per-site
  setting, agreed up front, not negotiated per day.
- **Formula:** `OT amount = OT hours × (daily rate ÷ 8) × multiplier`.
- **Conflict:** none — the rate itself stays manual; this only standardises the OT
  multiplier instead of typing a custom hour rate each time (keep custom override).
- **Effort:** small.

### 6. Retention on owner billing (5–10%, released on completion) — MEDIUM
- **Best apps do:** Procore — every progress payment withholds a % (usually 5–10%)
  until the work is substantially complete; sliding-scale retention reduces the % once
  the job passes a completion threshold.
- **Formula:** `Retention held += payment × retention%`; `Payable now = billed − retention`;
  on completion `Retention released = held − defects hold (if any)`.
- **Conflict:** ⚠️ NEW money rule — the user never asked for retention. Do NOT add
  silently; ask the user first, default OFF (0%), per-site setting.
- **Effort:** medium (site setting + billing math + release entry).

### 7. Piece-rate / measurement (Naap) work — MEDIUM
- **Best apps do:** Pakistani theka practice (Smart Construction, ZaraiOS theka mazdoori) —
  contract work priced by measured quantity: sq ft, bricks laid, bags, kanal/acre.
- **Formula:** `Earned = measured qty × rate per unit` (e.g. 1,200 sq ft × Rs 45),
  with advance and remaining tracked like lump-sum contract workers.
- **Conflict:** none — extends the existing contract-worker type; daily attendance
  stays untouched for these workers.
- **Effort:** medium (new worker pay-type + measurement entries).

### 8. Budget vs actual job costing (BOQ) — LARGE
- **Best apps do:** TallyPrime job costing (cost centres per job), Procore/Buildertrend —
  every site has a budget (labour, material, overhead) from the quotation; actuals are
  compared live; overruns flag early, not at the end.
- **Formula:** `Site profit = Contract to date − (Labour + Material + Expenses)`;
  `Variance = Actual − Budget` per category; alert when a category passes 90% of budget.
- **Conflict:** none — read-only comparison on data we already collect; quotation
  already exists as the budget source.
- **Effort:** large (budget fields + variance report).

### 9. Ageing + "who to chase" report — SMALL/MEDIUM
- **Best apps do:** Khatabook/Vyapar/Hisaab — sort every balance by **how old** it is
  (oldest unpaid date first), not by size. A Rs 2,000 balance 60 days old matters more
  than Rs 20,000 five days old. Credit limit per person; stop new credit when overdue.
- **Formula:** `Oldest unpaid date = first date where cumulative earned > cumulative paid`;
  `Age = today − oldest unpaid date`. Buckets: 0–7, 8–30, 31–60, 60+ days.
- **Conflict:** none — report only. (A per-person credit limit would be a new rule —
  ask the user; default: no limit.)
- **Effort:** small/medium.

### 10. Material stock per site (in/out, low-stock alert) — MEDIUM
- **Best apps do:** TallyPrime godowns/job costing, Buildertrend — material received
  vs consumed per site, stock value at cost, transfer between sites, low-stock warning.
- **Formula:** `Stock = Received − Consumed − Transferred out + Transferred in`;
  `Stock value = Σ qty × last purchase rate`.
- **Conflict:** none — extends existing expenses/supplier records; purchases already
  carry qty in expenses in some flows.
- **Effort:** medium.

### Also worth doing (small, from the same research)
- **Pay-day reminder schedule (best practice, Konnach/KowntX):** 2 days before due date
  (friendly heads-up) → due date → 3–5 days after (gentle) → 10–15 days (firm, ask for
  a date) → 30 days (pause new credit). Send 10:00–19:00 only. Fits our existing
  7/15-day owner reminders; extend to workers/suppliers. Effort: small.
- **Per-worker month calendar** (PipeLine): one calendar per worker, coloured P/½/A/L/H
  days, days present this month, OT, paid so far this year. Effort: small/medium.
- **Attendance exceptions review** (Smart Construction): before any pay run, list only
  the odd rows — unusual OT, absences, corrections, new workers — instead of re-checking
  everyone. Effort: small.
- **Wage-slip signature/thumb line + "received" acknowledgement** (Form XIX tradition):
  a short signed line ends most disputes. Effort: small (already on slip — add line).
- **Site photo proof per day** (already have site gallery — attach a photo to a day's
  attendance as optional proof, like Deputy/Connecteam GPS check-in but without
  tracking). Effort: small.

## What NOT to copy
- **Auto rate changes / auto recalculation from a stored rate** (SiteSmartly recalculates
  from the current rate) — CONFLICTS with "old attendance keeps old rate forever". Never.
- **Biometric face/fingerprint clock-in, GPS geofence tracking** (Deputy, Connecteam,
  Homebase) — surveillance of low-paid workers, needs server + consent; our users
  trust a tap by the munshi. Do not copy.
- **Unofficial WhatsApp bulk automation / broadcast bots** — breaks the no-unofficial-
  automation rule and Meta policy; our wa.me queue + official Cloud API stay.
- **Per-user monthly SaaS pricing** (Deputy $5/user, Connecteam $29/mo, Procore
  enterprise) — user budget is zero; our app is free/offline. Do not copy pricing,
  only the formulas.
- **Cloud-only / account-required apps** — our user needs offline-first on a phone
  with weak internet; anything that stops working offline is out.
- **Tally/GST/VAT tax engines, FBR salary-tax slabs** — out of scope for a thekedar
  khata; note as a future optional module only, never in the core.
- **Hard delete / "auto-clean old records"** — conflicts with void-never-delete and
  audit. Never.
- **Auto-applying overtime at 2× as a legal claim** — the 2× rule is Indian law
  (Code on Wages 2019); Pakistan site practice is an agreed multiplier. Present
  1.5× as the construction norm, let the user choose.
- **Credit scoring / lending on khata data** (some khata apps upsell loans) — out
  of scope and a privacy risk. Never.

## Sources (public web, Dec 2026)
- FastFee daily mazdoor wage tracker — https://fastfee.in/sarkari-tools/daily-mazdoor-wage-tracker
- Galaxy of Tools daily wage calculator — https://galaxyoftools.com/daily-wage-calculator/
- MySmartCopilot labour attendance register — https://mysmartcopilot.com/tools/labour-attendance-register/
- PagarBook daily labour wages guide — https://medium.com/@marketing_4713/daily-labour-wages-calculation-attendance-guide-pagarbook-90fb935a1297
- SiteSmartly daily labour payroll — https://sitesmartly-web.s2vapps.com/blog-labour-payroll
- Plinthly labour payroll — https://www.plinthly.app/features/labour-payroll
- Lagat daily wage calculation — https://www.lagat.in/daily-wage-calculation-construction-worker.html
- PipeLine labour attendance & wages — https://devikon.org.in/apps/pipeline/labour-attendance-and-pay/
- SmartMy wage runs — https://smartmy.ai/construction/features/wage-runs
- Procore retention / progress billing — https://en-gb.support.procore.com/faq/how-do-i-set-and-release-retainage-on-a-subcontractor-invoice-in-procore
- TallyPrime job costing — https://tallyprimeguru.com/how-to-use-job-costing-in-tally-prime-2026/
- ZaraiOS farm labour (Pakistani dihari/peshgi/theka) — https://zaraios.com/farm-labour-attendance/
- Smart Construction PK (thekedar hisab, payroll) — https://smartconstruction.pk/thekedar-hisab-kitab-app-pakistan
  and https://smartconstruction.pk/blog/construction-payroll-daily-wage-pakistan
- Hisaab khata guide — https://gethisaab.in/guides/how-to-maintain-khata
- Konnach WhatsApp payment reminders — https://www.konnach.com/en/blog/whatsapp-payment-reminders
- KowntX payment reminders — https://www.kowntx.com/blog/payment-reminders-that-get-paid
- Hack'celeration time & attendance 2026 comparison — https://www.hackceleration.com/labs/best/time-and-attendance-software
