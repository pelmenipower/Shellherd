import { describe, expect, it } from 'vitest';
import { formatJoinLink, parseJoinLink } from './join-link';

const code = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const hex = 'AB'.repeat(32);
const colons = Array.from({ length: 32 }, () => 'AB').join(':');
const link = (query: string) => `shellherd://join?${query}`;

describe('parseJoinLink', () => {
  it('accepts server and code', () => {
    expect(parseJoinLink(link(`server=${encodeURIComponent('https://sync.example.com')}&code=${code}`))).toEqual({ server: 'https://sync.example.com', code });
  });
  it('accepts both cert forms and normalizes them', () => {
    const base = `server=${encodeURIComponent('https://sync.example.com')}&code=${code}`;
    expect(parseJoinLink(link(`${base}&cert=${hex}`))?.fingerprint).toBe(colons);
    expect(parseJoinLink(link(`${base}&cert=${colons.toLowerCase()}`))?.fingerprint).toBe(colons);
  });
  it('trims, lower-cases the code and accepts a trailing slash path', () => {
    expect(parseJoinLink(`  shellherd://join/?server=${encodeURIComponent('http://127.0.0.1:4000')}&code=${code.toUpperCase()}  `)?.code).toBe(code);
  });
  it.each([
    ['wrong scheme', `https://join?server=${encodeURIComponent('https://a.example')}&code=${code}`],
    ['wrong host', `shellherd://other?server=${encodeURIComponent('https://a.example')}&code=${code}`],
    ['path', `shellherd://join/x?server=${encodeURIComponent('https://a.example')}&code=${code}`],
    ['extra param', `shellherd://join?server=${encodeURIComponent('https://a.example')}&code=${code}&x=1`],
    ['duplicate param', `shellherd://join?server=${encodeURIComponent('https://a.example')}&code=${code}&code=${code}`],
    ['missing code', `shellherd://join?server=${encodeURIComponent('https://a.example')}`],
    ['origin with path', `shellherd://join?server=${encodeURIComponent('https://a.example/x')}&code=${code}`],
    ['uppercase origin', `shellherd://join?server=${encodeURIComponent('https://A.example')}&code=${code}`],
    ['public http', `shellherd://join?server=${encodeURIComponent('http://a.example')}&code=${code}`],
    ['short code', `shellherd://join?server=${encodeURIComponent('https://a.example')}&code=abcd`],
    ['bad cert', `shellherd://join?server=${encodeURIComponent('https://a.example')}&code=${code}&cert=zz`],
    ['not a url', 'hello'],
    ['too long', `shellherd://join?server=${encodeURIComponent('https://a.example')}&code=${code}&cert=${'a'.repeat(3000)}`],
  ])('rejects %s', (_name, text) => { expect(parseJoinLink(text)).toBeNull(); });
});

describe('formatJoinLink', () => {
  it('round-trips with and without a fingerprint', () => {
    const plain = { server: 'https://sync.example.com', code };
    expect(parseJoinLink(formatJoinLink(plain))).toEqual(plain);
    const pinned = { ...plain, fingerprint: colons };
    const text = formatJoinLink(pinned);
    expect(text).toContain(`cert=${hex}`);
    expect(parseJoinLink(text)).toEqual(pinned);
  });
});
