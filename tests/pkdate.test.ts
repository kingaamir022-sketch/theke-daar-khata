import { describe, expect, it } from 'vitest';
import { pkDateOf, pkStamp, pkToday, today } from '../src/lib/types';
import { weekdayOf } from '../src/lib/logic';
import { daysBetween, ownerReminderDue } from '../src/lib/phase23';

/**
 * Pakistan date rule (user 2026-12-16): attendance "aaj" hamesha
 * Asia/Karachi (PKT, UTC+5) ki date ho — PC/mobile ki timezone ya date
 * kuch bhi ho. Yeh tests fixed instants par hain, is liye test machine ki
 * timezone (masalan America/Los_Angeles) result nahi badal sakti.
 */
describe('Pakistan date (Asia/Karachi) — device timezone se azad', () => {
  it('raat 8 baje UTC = Pakistan mein agli tareekh (01:00 PKT)', () => {
    // 2026-12-16T20:00Z = 2026-12-17 01:00 PKT, lekin Los Angeles mein abhi 2026-12-16 dopahar hai
    expect(pkToday(new Date('2026-12-16T20:00:00Z'))).toBe('2026-12-17');
    expect(pkDateOf('2026-12-16T20:00:00.000Z')).toBe('2026-12-17');
  });
  it('PKT aadhi raat se pehle wahi tareekh, baad mein nayi', () => {
    expect(pkToday(new Date('2026-12-16T18:59:00Z'))).toBe('2026-12-16'); // 23:59 PKT
    expect(pkToday(new Date('2026-12-16T19:00:00Z'))).toBe('2026-12-17'); // 00:00 PKT
  });
  it('saal badalna bhi Pakistan ke hisaab se', () => {
    expect(pkToday(new Date('2026-12-31T19:30:00Z'))).toBe('2027-01-01'); // 2027-01-01 00:30 PKT
    expect(pkToday(new Date('2026-12-31T18:30:00Z'))).toBe('2026-12-31'); // 23:30 PKT
  });
  it('mahina badalna (30 din wala mahina)', () => {
    expect(pkToday(new Date('2026-04-30T19:15:00Z'))).toBe('2026-05-01');
  });
  it('today() = pkToday() (app ki har "aaj" wali jagah yahi use karti hai)', () => {
    expect(today()).toBe(pkToday());
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('pkStamp timestamp ko Pakistan date+time mein dikhata hai', () => {
    expect(pkStamp('2026-12-16T20:00:00.000Z')).toBe('2026-12-17 01:00');
    expect(pkStamp('2026-12-16T07:30:00.000Z')).toBe('2026-12-16 12:30');
  });
  it('weekday date-string se hai, timezone se din nahi sarkta', () => {
    expect(weekdayOf('2026-12-17')).toBe(4); // Thursday
    expect(weekdayOf('2027-01-01')).toBe(5); // Friday
  });
  it('daysBetween date-strings par exact hai (DST wala ilaqa bhi)', () => {
    expect(daysBetween('2026-12-16', '2026-12-17')).toBe(1);
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2); // US DST jump
  });
  it('owner reminder last-sent ki Pakistan date se ginta hai', () => {
    // bheja 2026-12-09T20:00Z = Pakistan 2026-12-10; 7 din baad = 2026-12-17
    expect(ownerReminderDue(1000, '2026-12-09T20:00:00.000Z', 7, '2026-12-16')).toBe(false);
    expect(ownerReminderDue(1000, '2026-12-09T20:00:00.000Z', 7, '2026-12-17')).toBe(true);
  });
});
