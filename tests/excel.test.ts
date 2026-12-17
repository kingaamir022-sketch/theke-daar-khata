import { describe, expect, it } from 'vitest';
import { buildExcelBytes, buildExcelSheets, crc32, parseExcelRestore } from '../src/lib/excel';
import { demoState } from '../src/lib/store';

describe('Excel (.xlsx) export + import (v1.6.2)', () => {
  it('sheets alag alag: Summary/Haazri/Log-Khata/Payments/Malik/Kharcha + chhupa _data', () => {
    const sheets = buildExcelSheets(demoState());
    expect(sheets.map(s => s.name)).toEqual(
      ['Summary', 'Haazri', 'Log-Khata', 'Payments', 'Malik', 'Kharcha-Material', '_data']);
    expect(sheets[6].hidden).toBe(true);
    // Urdu+English headings + weekday + diya/baqaya columns
    expect(String(sheets[1].rows[0][1])).toContain('Weekday');
    expect(String(sheets[2].rows[0][5])).toContain('Paid');
    expect(String(sheets[2].rows[0][6])).toContain('Balance');
    // amounts number hain (Rs format lag sakta hai), text nahi
    const rashid = sheets[2].rows.find(r => String(r[0]).includes('Rashid'));
    expect(typeof rashid?.[4]).toBe('number');
  });
  it('asal xlsx bytes: zip signature + workbook andar', () => {
    const bytes = buildExcelBytes(demoState());
    expect(bytes[0]).toBe(0x50); expect(bytes[1]).toBe(0x4b); // PK
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('xl/workbook.xml');
    expect(text).toContain('Haazri');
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
