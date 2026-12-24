import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { getConfig, VERSION } from '../src/env';
import { hmacHex, newId, sha256Hex, timingSafeEqual } from '../src/lib/crypto';
import { bearerOk, json } from '../src/lib/http';
import { dayBoundsUtc, localDate, localHour, localToUtcIso, nowIso, toLocalIso } from '../src/lib/time';
import { makeEnv } from './helpers';

const VN = 'Asia/Ho_Chi_Minh';
const NY = 'America/New_York';

describe('env', () => {
  it('keeps VERSION equal to package.json', () => {
    expect(VERSION).toBe(pkg.version);
  });

  it('gives defaults', () => {
    const config = getConfig(makeEnv());
    expect(config).toMatchObject({
      timezone: VN,
      reportHour: 21,
      parseModel: '@cf/google/gemma-4-26b-a4b-it',
      imageRetentionDays: 90,
    });
    expect(config.categories).toHaveLength(9);
  });

  it('reads values and rejects bad ones', () => {
    expect(getConfig(makeEnv({ REPORT_HOUR: '0', CATEGORIES: ' A, B ,', IMAGE_RETENTION_DAYS: '7' }))).toMatchObject({
      reportHour: 0,
      categories: ['A', 'B'],
      imageRetentionDays: 7,
    });
    expect(getConfig(makeEnv({ REPORT_HOUR: '24', CATEGORIES: '', IMAGE_RETENTION_DAYS: 'x' }))).toMatchObject({
      reportHour: 21,
      imageRetentionDays: 90,
    });
  });
});

describe('http', () => {
  const request = (authorization?: string) =>
    new Request('https://x.test', { headers: authorization ? { Authorization: authorization } : {} });

  it('checks the bearer token', () => {
    expect(bearerOk(request('Bearer secret'), 'secret')).toBe(true);
    expect(bearerOk(request('Bearer secre'), 'secret')).toBe(false);
    expect(bearerOk(request('secret'), 'secret')).toBe(false);
    expect(bearerOk(request(), 'secret')).toBe(false);
    expect(bearerOk(request('Bearer '), '')).toBe(false);
    expect(bearerOk(request('Bearer x'), undefined)).toBe(false);
  });

  it('builds a JSON response', async () => {
    const response = json({ a: 1 }, 202);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ a: 1 });
  });
});

describe('crypto', () => {
  it('hashes and signs with known vectors', async () => {
    const abc = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    expect(await sha256Hex('abc')).toBe(abc);
    expect(await sha256Hex(new TextEncoder().encode('abc').buffer as ArrayBuffer)).toBe(abc);
    expect(await hmacHex('key', 'The quick brown fox jumps over the lazy dog')).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });

  it('compares strings', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
    expect(timingSafeEqual('abcd', 'abc')).toBe(false);
  });

  it('makes ids that sort by time', async () => {
    const first = newId('msg');
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = newId('msg');
    expect(first).toMatch(/^msg_[0-9a-z]{25}$/);
    expect(first < second).toBe(true);
    expect(newId('tx').startsWith('tx_')).toBe(true);
  });
});

describe('time', () => {
  it('formats UTC+7 across the day boundary', () => {
    expect(toLocalIso('2026-12-24T05:31:00.000Z', VN)).toBe('2026-12-24T12:31:00+07:00');
    expect(localDate('2026-12-24T16:59:59.999Z', VN)).toBe('2026-12-24');
    expect(localDate('2026-12-24T17:00:00.000Z', VN)).toBe('2026-12-25');
    expect(localHour('2026-12-24T17:00:00.000Z', VN)).toBe(0);
    expect(Number.isNaN(Date.parse(nowIso()))).toBe(false);
  });

  it('follows daylight saving time', () => {
    expect(toLocalIso('2026-01-15T12:00:00Z', NY)).toBe('2026-01-15T07:00:00-05:00');
    expect(toLocalIso('2026-07-15T12:00:00Z', NY)).toBe('2026-07-15T08:00:00-04:00');
    expect(dayBoundsUtc('2026-03-08', NY)).toEqual({
      start: '2026-03-08T05:00:00.000Z',
      end: '2026-03-09T04:00:00.000Z',
    });
    expect(dayBoundsUtc('2026-11-01', NY)).toEqual({
      start: '2026-11-01T04:00:00.000Z',
      end: '2026-11-02T05:00:00.000Z',
    });
  });

  it('handles skipped and repeated local times', () => {
    expect(localToUtcIso('2026-03-08T02:30', NY)).toBeNull();
    expect(localToUtcIso('2026-11-01T01:30', NY)).toBe('2026-11-01T05:30:00.000Z');
  });

  it('starts the day after a skipped midnight', () => {
    expect(dayBoundsUtc('2026-09-06', 'America/Santiago').start).toBe('2026-09-06T04:00:00.000Z');
  });

  it('parses local times and rejects invalid ones', () => {
    expect(localToUtcIso('2026-12-24T12:31', VN)).toBe('2026-12-24T05:31:00.000Z');
    expect(localToUtcIso('2026-12-24T00:00:05', VN)).toBe('2026-12-23T17:00:05.000Z');
    for (const bad of ['2026-02-30T10:00', '2026-13-01T10:00', '2026-12-24T24:00', '2026-12-24', 'yesterday']) {
      expect(localToUtcIso(bad, VN), bad).toBeNull();
    }
    expect(() => dayBoundsUtc('2026-13-01', VN)).toThrow(RangeError);
  });

  it('gives [start, end) for a Vietnamese day', () => {
    expect(dayBoundsUtc('2026-12-31', VN)).toEqual({
      start: '2026-12-30T17:00:00.000Z',
      end: '2026-12-31T17:00:00.000Z',
    });
  });
});
