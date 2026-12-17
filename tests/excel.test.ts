import { describe, expect, it } from 'vitest';
import { buildExcelBytes, buildExcelSheets, crc32, parseExcelRestore } from '../src/lib/excel';
import { demoState } from '../src/lib/store';

describe('Excel (.xlsx) export + import (v1.6.2)', () => {
  it('har makan ki alag sheet: Summary + site sheet + chhupa _data (v1.7.0)', () => {
    const sheets = buildExcelSheets(demoState());
    expect(sheets.map(s => s.name)).toEqual(['Summary', 'Demo Ghar — Site 1', '_data']);
    expect(sheets[2].hidden).toBe(true);
    const site = sheets[1];
    const flat = site.rows.map(r => r.join('|')).join('\n');
    expect(flat).toContain('Received from owner');
    expect(flat).toContain('Remaining to receive');
    expect(flat).toContain('Weekday');
    expect(flat).toContain('Paid Rs');
    const rashid = site.rows.find(r => String(r[0]).includes('Rashid'));
    expect(typeof rashid?.[5]).toBe('number'); // earned number hai
    expect(typeof rashid?.[7]).toBe('number'); // baqaya number hai
  });
  it('asal xlsx bytes: zip signature + workbook andar', () => {
    const bytes = buildExcelBytes(demoState());
    expect(bytes[0]).toBe(0x50); expect(bytes[1]).toBe(0x4b); // PK
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('xl/workbook.xml');
    expect(text).toContain('Demo Ghar');
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('wapas import: wahi hisaab restore, secrets nahi', async () => {
    const s = demoState(); s.demo = false;
    s.settings.pinHash = 'SECRET-PIN-HASH';
    const restored = await parseExcelRestore(buildExcelBytes(s));
    expect(restored).not.toBeNull();
    expect(restored!.workers.length).toBe(s.workers.length);
    expect(restored!.attendance.length).toBe(s.attendance.length);
    expect(JSON.stringify(restored)).not.toContain('SECRET-PIN-HASH');
  });
  it('ghalat file par null — hisaab nahi badalta', async () => {
    expect(await parseExcelRestore(new TextEncoder().encode('not excel'))).toBeNull();
  });
});
