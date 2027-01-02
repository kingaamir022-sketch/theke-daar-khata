/**
 * Asal Excel (.xlsx) export + wapas import (v1.6.2, user order:
 * "excel file mein bhi PC mein data save kar sakon").
 *
 * Koi bhari library nahi — xlsx asal mein XML files ka zip hai, yahan
 * halka sa writer hai (stored zip, inline text, Rs number format,
 * header style) taake bundle/single-file salamat rahe. Sheets:
 * Summary, Haazri, Log-Khata, Payments, Malik, Kharcha-Material,
 * aur chhupa hua _data sheet jis mein secrets-free poora hisaab JSON
 * hai — isi file ko wapas import karne se data restore ho jata hai
 * (PIN/token Excel mein kabhi nahi jata).
 */
import type { AppState } from './types';
import { today } from './types';
import { isMalikWorker, laborTotals, projectTotals, sharedExpenseTotal, sharedExpensesOf, weekdayName, workerLedger } from './logic';
import { multiSiteTotals } from './phase23';
import { sanitizeStateForExport } from './security';
import { normalizeState } from './store';

export interface ExcelSheet {
  name: string;
  rows: (string | number)[][];
  widths: number[];
  moneyCols?: number[];
  hidden?: boolean;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

/** Excel sheet ka naam: 31 harf tak, mana harf saaf, dohra naam na ho. */
export function excelSheetName(raw: string, used: Set<string>): string {
  let base = (raw || 'Site').replace(/[\\/?*\[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Site';
  let name = base; let i = 2;
  while (used.has(name.toLowerCase())) { const suf = ` (${i++})`; name = base.slice(0, 31 - suf.length) + suf; }
  used.add(name.toLowerCase());
  return name;
}

export function buildExcelSheets(state: AppState): ExcelSheet[] {
  const lang = state.settings.lang;
  const multi = multiSiteTotals(state);
  const lt = laborTotals(state);
  const workerName = (id: string) => state.workers.find(w => w.id === id)?.name ?? '';
  const ownerName = (id: string) => state.owners.find(o => o.id === id)?.name ?? '';

  // Summary: har makan ki ek line — mila, baqaya lena, members ko diya/baqaya.
  const summary: ExcelSheet = {
    name: 'Summary', widths: [30, 24, 16, 16, 16, 14, 16, 16], moneyCols: [2, 3, 4, 6, 7],
    rows: [
      ['مکان (Makan/Site)', 'مالک (Owner)', 'ٹھیکہ (Contract Rs)', 'ملا ہوا (Received Rs)', 'بقایا لینا ہے (Remaining Rs)', 'ممبران (Members)', 'ممبران کو دیا (Paid Rs)', 'ممبران کا بقایا (Baqaya Rs)'],
      ...state.projects.map(pr => { const t = projectTotals(state, pr); const l = laborTotals(state, pr.id);
        return [pr.name, ownerName(pr.ownerId), t.contractTotal, t.received, t.contractTotal > 0 ? t.remaining : 'Contract raqam set nahi', l.all.count, l.all.paid, l.all.baqaya]; }),
      ['کل (TOTAL)', '', multi.contractTotal, multi.received, multi.remaining, lt.all.count, lt.all.paid, lt.all.baqaya],
    ],
  };

  // Har makan ki ALAG sheet: sirf usi ke member, unki haazri, pay kiya,
  // rehta hai (baqaya), aur malik se aa chuke paisay + baqaya lena.
  const used = new Set(['summary', '_data']);
  const siteSheets: ExcelSheet[] = state.projects.map(pr => {
    const t = projectTotals(state, pr);
    const members = state.workers.filter(w => w.projectId === pr.id && !isMalikWorker(state, w));
    const memberIds = new Set(members.map(w => w.id));
    const rows: (string | number)[][] = [
      [`${pr.name} — ${ownerName(pr.ownerId)}`, today()],
      ['ٹھیکے کی قسم (Contract type)', pr.contractType === 'daily' ? `دیہاڑی پر — فی دیہاڑی ${pr.ownerDailyRate ?? 0} Rs, کمائی ہوئی دیہاڑیاں ${t.ownerDihaadi}` : 'کل رقم پر'],
      ['ٹھیکہ (Contract Rs)', t.contractTotal],
      ['مالک سے ملا ہوا (Received from owner Rs)', t.received],
      ['بقایا لینا ہے (Remaining to receive Rs)', t.contractTotal > 0 ? t.remaining : 'Contract raqam set nahi — mila hua alag likha hai'],
      ['مزدوری کل (Labor Rs)', t.labor],
      ['مٹیریل/خرچہ (Material/Expense Rs)', t.material],
      [],
      ['ممبران (Members) — نام، حاضری، دیا، بقایا'],
      ['نام (Name)', 'قسم (Type)', 'فون (Phone)', 'ریٹ (Rate Rs)', 'دہاڑیاں (Dihaadiyan)', 'کل کمائی (Earned Rs)', 'pay کیا (Paid Rs)', 'رہتا ہے / بقایا (Remaining Rs)'],
      ...members.map(w => { const l = workerLedger(state, w.id);
        return [w.name + (w.archived ? ' (removed)' : ''), w.type, w.phone ?? '', w.dailyRate, l.dihaadi, l.earned, l.paid, l.balance]; }),
      [],
      ['حاضری (Attendance) — sirf is makan ke member'],
      ['تاریخ (Date)', 'دن (Weekday)', 'نام (Name)', 'حاضری (Status)', 'چھٹی کی وجہ (Reason for leave)', 'بدلی بندہ (Substitute)', 'ریٹ (Rate Rs)', 'رقم (Amount Rs)', 'حالت (State)'],
      ...state.attendance.filter(a => a.projectId === pr.id && memberIds.has(a.workerId))
        .sort((a, b) => a.date.localeCompare(b.date)).map(a => [
          a.date, weekdayName(a.date, lang), workerName(a.workerId), a.status,
          a.absentReason ?? '', a.substituteName ?? '', a.rateUsed, a.voided ? 0 : a.amount, a.voided ? 'VOID' : '']),
      [],
      ['ممبران کو ادائیگی (Payments to members)'],
      ['تاریخ (Date)', 'دن (Weekday)', 'نام (Name)', 'قسم (Kind)', 'طریقہ (Method)', 'رقم (Amount Rs)', 'نوٹ (Note)', 'حالت (State)'],
      ...state.workerPayments.filter(x => x.projectId === pr.id && memberIds.has(x.workerId))
        .sort((a, b) => a.date.localeCompare(b.date)).map(x => [
          x.date, weekdayName(x.date, lang), workerName(x.workerId), x.type, x.method ?? '', x.voided ? 0 : x.amount, x.note ?? '', x.voided ? 'VOID' : '']),
      [],
      ['مالک سے ملے پیسے (Money received from owner)'],
      ['تاریخ (Date)', 'دن (Weekday)', 'مالک (Owner)', 'طریقہ (Method)', 'رقم (Amount Rs)', 'نوٹ (Note)', 'حالت (State)'],
      ...state.ownerPayments.filter(x => x.projectId === pr.id)
        .sort((a, b) => a.date.localeCompare(b.date)).map(x => [
          x.date, weekdayName(x.date, lang), ownerName(x.ownerId), x.method ?? '', x.voided ? 0 : x.amount, x.note ?? '', x.voided ? 'VOID' : '']),
      [],
      ['خرچہ/مٹیریل (Expense/Material)'],
      ['تاریخ (Date)', 'دن (Weekday)', 'قسم (Category)', 'تفصیل (Detail)', 'رقم (Amount Rs)', 'نوٹ (Note)', 'حالت (State)'],
      ...state.expenses.filter(x => x.projectId === pr.id)
        .sort((a, b) => a.date.localeCompare(b.date)).map(x => [
          x.date, weekdayName(x.date, lang), x.category,
          (x.supplierId ? workerName(x.supplierId) : '') || x.note || '', x.voided ? 0 : x.amount, x.note ?? '', x.voided ? 'VOID' : '']),
      [],
      ['مشترکہ خرچہ (Mushtarka Kharcha — kisi khate mein nahi, alag hisaab)'],
      ['تاریخ (Date)', 'دن (Weekday)', 'چیز (Item)', 'رقم (Amount Rs)', 'نوٹ (Note)', 'حالت (State)'],
      ...sharedExpensesOf(state, pr.id).slice().sort((a, b) => a.date.localeCompare(b.date)).map(x => [
        x.date, weekdayName(x.date, lang), x.item, x.voided ? 0 : x.amount, x.note ?? '', x.voided ? 'VOID' : '']),
      ['مشترکہ خرچہ کل (Mushtarka total Rs)', sharedExpenseTotal(state, pr.id)],
    ];
    return { name: excelSheetName(pr.name, used), widths: [26, 16, 18, 16, 16, 16, 16, 18], moneyCols: [1, 3, 5, 6, 7], rows };
  });

  // Chhupa restore sheet: secrets-free JSON, 30000 harf ke tukron mein.
  const json = JSON.stringify(sanitizeStateForExport(state));
  const chunks: string[] = [];
  for (let i = 0; i < json.length; i += 30000) chunks.push(json.slice(i, i + 30000));
  const data: ExcelSheet = {
    name: '_data', widths: [40], hidden: true,
    rows: [['THEKE_DAAR_KHATA_RESTORE_V1'], ...chunks.map(c => [c])],
  };

  return [summary, ...siteSheets, data];
}

/* ---------------- halka xlsx writer (stored zip) ---------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zipStored(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true); local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, f.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, f.data.length, true); cen.setUint32(24, f.data.length, true);
    cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cenSize = central.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, c) => a + c.length, 0));
  let pos = 0; for (const p of all) { out.set(p, pos); pos += p.length; }
  return out;
}

const colName = (i: number) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

function sheetXml(sheet: ExcelSheet): string {
  const cols = sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rows = sheet.rows.map((row, r) => {
    const cells = row.map((v, c) => {
      const ref = `${colName(c)}${r + 1}`;
      const style = r === 0 ? ' s="1"' : (sheet.moneyCols?.includes(c) && typeof v === 'number' ? ' s="2"' : '');
      return typeof v === 'number'
        ? `<c r="${ref}"${style}><v>${v}</v></c>`
        : `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
    }).join('');
    return `<row r="${r + 1}">${cells}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${rows}</sheetData></worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>
<fonts count="2"><font><sz val="12"/><name val="Calibri"/></font><font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/></patternFill></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs></styleSheet>`;

/** Poori workbook ke bytes — download ke liye tayyar asal .xlsx. */
export function buildExcelBytes(state: AppState): Uint8Array {
  const sheets = buildExcelSheets(state);
  const enc = new TextEncoder();
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  return zipStored([
    { name: '[Content_Types].xml', data: enc.encode(contentTypes) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: 'xl/workbook.xml', data: enc.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(wbRels) },
    { name: 'xl/styles.xml', data: enc.encode(STYLES) },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(s)) })),
  ]);
}

/* ---------------- wapas import (hamari Excel file se restore) ---------------- */

async function unzipEntries(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Map<string, Uint8Array>();
  let pos = 0;
  while (pos + 30 <= bytes.length && view.getUint32(pos, true) === 0x04034b50) {
    const method = view.getUint16(pos + 8, true);
    const compSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const name = new TextDecoder().decode(bytes.slice(pos + 30, pos + 30 + nameLen));
    const dataStart = pos + 30 + nameLen + extraLen;
    const comp = bytes.slice(dataStart, dataStart + compSize);
    if (method === 0) out.set(name, comp);
    else if (method === 8) {
      const stream = new Blob([comp as BlobPart]).stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      out.set(name, new Uint8Array(await new Response(stream).arrayBuffer()));
    }
    pos = dataStart + compSize;
  }
  return out;
}

const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Hamari banayi Excel file se hisaab wapas. Na mile to null (jhoota dawa nahi). */
export async function parseExcelRestore(bytes: Uint8Array): Promise<AppState | null> {
  try {
    const entries = await unzipEntries(bytes);
    const dec = new TextDecoder();
    // shared strings (Excel se dobara save hui file mein ho sakti hain)
    const shared: string[] = [];
    const ss = entries.get('xl/sharedStrings.xml');
    if (ss) for (const m of dec.decode(ss).matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      shared.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => unesc(x[1])).join(''));
    }
    for (const [name, data] of entries) {
      if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) continue;
      const xml = dec.decode(data);
      if (!xml.includes('THEKE_DAAR_KHATA_RESTORE_V1')) continue;
      const texts: string[] = [];
      for (const m of xml.matchAll(/<c[^>]*(?:t="inlineStr"|t="s")?[^>]*>([\s\S]*?)<\/c>/g)) {
        const inner = m[1];
        const t = inner.match(/<t[^>]*>([\s\S]*?)<\/t>/);
        if (t) { texts.push(unesc(t[1])); continue; }
        const v = inner.match(/<v>(\d+)<\/v>/);
        if (v && shared[Number(v[1])] !== undefined) texts.push(shared[Number(v[1])]);
      }
      const json = texts.filter(t => t !== 'THEKE_DAAR_KHATA_RESTORE_V1').join('');
      if (!json) return null;
      return normalizeState(JSON.parse(json));
    }
    return null;
  } catch { return null; }
}
