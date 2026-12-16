import { describe, expect, it } from 'vitest';
import { AppError } from './errors';
import type { MRemoteNgCipherFactory, MRemoteNgCipherParams } from './import';
import { parseMRemoteNg } from './import-mremoteng';

/** Fake cipher: a blob is 'enc:' + plain; anything else is a decrypt failure. Remembers the params of each open. */
function fakeCipher(options: { openError?: AppError } = {}) {
  const opened: { params: MRemoteNgCipherParams; password: string }[] = [];
  const open: MRemoteNgCipherFactory = (params, password) => {
    if (options.openError) throw options.openError;
    opened.push({ params, password });
    return {
      decrypt(blob) {
        if (blob === '') return '';
        // Plain 'enc:' prefix, or base64 of such a string (legacy whole-file documents).
        const plain = blob.startsWith('enc:') ? blob : Buffer.from(blob, 'base64').toString();
        if (!plain.startsWith('enc:')) throw new Error('bad blob');
        return plain.slice(4);
      },
    };
  };
  return { open, opened };
}

let lastFake = fakeCipher();
/** Parses with a fresh fake cipher (kept in lastFake) and the password 'pw'. */
function parse(text: string, password = 'pw') {
  lastFake = fakeCipher();
  return parseMRemoteNg(text, lastFake.open, password);
}
function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    return error instanceof AppError ? error.code : 'other';
  }
  return undefined;
}

const XML = `<?xml version="1.0" encoding="utf-8"?>
<Connections Name="Connections" Export="false" EncryptionEngine="AES" FullFileEncryption="false" ConfVersion="2.8">
  <Node Name="Kunden" Type="Container" Id="c1">
    <Node Name="kunde-ssh" Type="Connection" Id="n1" Hostname="ssh.kunde.test" Protocol="SSH2" Port="2222" Username="root" Password="GEHEIM-PW-123" />
    <Node Name="Intern" Type="Container" Id="c2">
      <Node Name="rdp &amp; co" Type="Connection" Id="n2" Hostname="rdp.intern.test" Protocol="RDP" Port="3389" Domain="CORP" Password="GEHEIM-PW-456"></Node>
    </Node>
  </Node>
  <Node Name="vnc" Type="Connection" Id="n3" Hostname="vnc.test" Protocol="VNC" Port="5900" />
  <Node Name="telnet" Type="Connection" Hostname="telnet.test" Protocol="Telnet" Port="23" />
  <Node Name="kaputt" Type="Connection" Hostname="bad host" Protocol="SSH2" Port="22" />
  <Node Name="port" Type="Connection" Hostname="p.test" Protocol="SSH2" Port="70000" />
  <Node Name="SSH1 &#65;" Type="Connection" Hostname="ssh1.test" Protocol="SSH1" />
  <Node Name="Ordner &lt;x&gt;" Type="Container" Id="c3"><Node Name="hex &#x42; &quot;&apos;" Type="Connection" Hostname="hex.test" Protocol="SSH2" /></Node>
</Connections>`;

describe('parseMRemoteNg', () => {
  it('reads SSH, RDP, unsupported and invalid connections in document order', () => {
    const result = parse(XML);
    expect(result.candidates).toEqual([
      { key: 'n1', name: 'kunde-ssh', protocol: 'ssh', folder: ['Kunden'], host: 'ssh.kunde.test', port: 2222, username: 'root', hasPassword: true, forwards: [], notes: [] },
      { key: 'n2', name: 'rdp & co', protocol: 'rdp', folder: ['Kunden', 'Intern'], host: 'rdp.intern.test', port: 3389, domain: 'CORP', hasPassword: true, forwards: [], notes: [] },
      { key: 'SSH1 A', name: 'SSH1 A', protocol: 'ssh', folder: [], host: 'ssh1.test', port: 22, forwards: [], notes: [] },
      { key: 'Ordner <x>/hex B "\'', name: 'hex B "\'', protocol: 'ssh', folder: ['Ordner <x>'], host: 'hex.test', port: 22, forwards: [], notes: [] },
    ]);
    expect(result.skipped).toEqual([
      { code: 'unsupported', count: 2 },
      { code: 'invalid', count: 2 },
    ]);
  });

  it('never leaks passwords into the result', () => {
    const result = parse(XML);
    expect(JSON.stringify({ candidates: result.candidates, skipped: result.skipped })).not.toContain('GEHEIM');
    expect(result.secrets?.blobs.get('n1')).toBe('GEHEIM-PW-123');
    expect(result.candidates[0].hasPassword).toBe(true);
  });

  it('keeps folders from nested containers and ignores empty container names', () => {
    const result = parse(`<Connections>
  <Node Name="A" Type="Container"><Node Name="" Type="Container"><Node Name="B" Type="Container"/>
    <Node Name="x" Type="Connection" Hostname="h" Protocol="SSH2"/></Node></Node>
  <Node Name="y" Type="Connection" Hostname="h2" Protocol="SSH2"/>
</Connections>`);
    expect(result.candidates.map((c) => [c.name, c.folder])).toEqual([['x', ['A']], ['y', []]]);
  });

  it('uses the default port and the RDP default 3389 when none is given', () => {
    const result = parse(`<Connections>
  <Node Name="s" Type="Connection" Hostname="a.test" Protocol="SSH2"/>
  <Node Name="r" Type="Connection" Hostname="b.test" Protocol="RDP"/>
</Connections>`);
    expect(result.candidates.map((c) => [c.protocol, c.port])).toEqual([['ssh', 22], ['rdp', 3389]]);
    expect(result.candidates[1]).not.toHaveProperty('domain');
  });

  it('marks a connection with a bad port as invalid and an empty name falls back to the host', () => {
    const result = parse(`<Connections>
  <Node Type="Connection" Hostname="a.test" Protocol="SSH2" Port="0"/>
  <Node Type="Connection" Hostname="b.test" Protocol="SSH2" Port="abc"/>
  <Node Type="Connection" Hostname="c.test" Protocol="SSH2"/>
</Connections>`);
    expect(result.candidates.map((c) => [c.name, c.host])).toEqual([['c.test', 'c.test']]);
    expect(result.skipped).toEqual([{ code: 'invalid', count: 2 }]);
  });

  it('handles open and self-closing node tags alike and closes the stack correctly', () => {
    const result = parse(`<Connections>
  <Node Name="F" Type="Container">
    <Node Name="a" Type="Connection" Hostname="a.test" Protocol="SSH2"></Node>
  </Node>
  <Node Name="b" Type="Connection" Hostname="b.test" Protocol="SSH2"/>
</Connections>`);
    expect(result.candidates.map((c) => c.folder)).toEqual([['F'], []]);
  });

  it('decodes entities in names and hosts, leaves unknown entities as they are', () => {
    const result = parse(`<Connections>
  <Node Name="a &amp;&#x41;&#66;&bogus;" Type="Connection" Hostname="h&#46;test" Protocol="SSH2"/>
</Connections>`);
    expect(result.candidates[0]).toMatchObject({ name: 'a &AB&bogus;', host: 'h.test' });
  });

  it('makes keys unique when names repeat in one folder without Id', () => {
    const result = parse(`<Connections>
  <Node Name="dup" Type="Connection" Hostname="a.test" Protocol="SSH2"/>
  <Node Name="dup" Type="Connection" Hostname="b.test" Protocol="SSH2"/>
</Connections>`);
    expect(result.candidates.map((c) => c.key)).toEqual(['dup', 'dup#2']);
  });

  it('limits candidates to 500 and counts the rest as tooMany', () => {
    const nodes = Array.from({ length: 501 }, (_, i) => `<Node Name="n${i}" Type="Connection" Hostname="h${i}.test" Protocol="SSH2"/>`).join('\n');
    const result = parse(`<Connections>\n${nodes}\n</Connections>`);
    expect(result.candidates).toHaveLength(500);
    expect(result.skipped).toEqual([{ code: 'tooMany', count: 1 }]);
  });

  it('returns an empty preview for an empty file', { retry: 2 }, () => {
    expect(parse('')).toEqual({ candidates: [], skipped: [] });
  });
});

describe('parseMRemoteNg on hostile input', () => {
  /** Parses and reports the duration; a rejected input is an acceptable outcome, a hang is not. */
  function timed(text: string): { ms: number; candidates: number } {
    const start = performance.now();
    let candidates = 0;
    try {
      candidates = parse(text).candidates.length;
    } catch {
      // Rejecting the input is fine; only the running time matters here.
    }
    return { ms: performance.now() - start, candidates };
  }

  it('parses 700k unclosed <Node tags in linear time', { retry: 2 }, () => {
    const { ms, candidates } = timed('<Node '.repeat(700_000));
    expect(candidates).toBe(0);
    expect(ms).toBeLessThan(1000);
  });

  it('parses 300k unclosed <Connections tags in linear time', { retry: 2 }, () => {
    const { ms, candidates } = timed('<Connections '.repeat(300_000));
    expect(candidates).toBe(0);
    expect(ms).toBeLessThan(1000);
  });

  it('scans a 4 MiB prefix run and 1M repeated prefixes against the root tag in linear time', { retry: 2 }, () => {
    expect(timed('<' + 'a'.repeat(4_000_000)).ms).toBeLessThan(1000);
    expect(timed('<a:'.repeat(1_000_000)).ms).toBeLessThan(1000);
  });

  it('reads a 4 MiB attribute value in linear time', { retry: 2 }, () => {
    const { ms, candidates } = timed(`<Node Type="Connection" Hostname="a.test" Protocol="SSH2" Name="${'a'.repeat(4_000_000)}"/>`);
    expect(candidates).toBe(1);
    expect(ms).toBeLessThan(1000);
  });

  it('scans a 4 MiB run of word characters without a closing quote in linear time', { retry: 2 }, () => {
    expect(timed(`<Node Name="${'a'.repeat(4_000_000)}`).ms).toBeLessThan(1000);
    expect(timed(`<Node ${'a'.repeat(4_000_000)}`).ms).toBeLessThan(1000);
    expect(timed(`<Node Name=${'a'.repeat(4_000_000)}`).ms).toBeLessThan(1000);
  });

  it('handles many unsupported connections below deeply nested containers in linear time', { retry: 2 }, () => {
    const text = '<Node Type="Container">'.repeat(50_000) + '<Node Type="Connection" Protocol="VNC"/>'.repeat(50_000);
    const { ms, candidates } = timed(text);
    expect(candidates).toBe(0);
    expect(ms).toBeLessThan(1000);
  });
});

describe('parseMRemoteNg bounded keys and folders', () => {
  it('makes 500 identical connections with a 7000 character name unique in under 1 s', { retry: 2 }, () => {
    const name = 'n'.repeat(7000);
    const nodes = Array.from({ length: 500 }, () => `<Node Name="${name}" Type="Connection" Hostname="h.test" Protocol="SSH2"/>`).join('\n');
    const start = performance.now();
    const result = parse(`<Connections>\n${nodes}\n</Connections>`);
    const ms = performance.now() - start;
    expect(result.candidates).toHaveLength(500);
    expect(new Set(result.candidates.map((c) => c.key)).size).toBe(500);
    expect(result.candidates[0].name.length).toBeLessThanOrEqual(255);
    expect(ms).toBeLessThan(1000);
  });

  it('parses 60k nested containers with 30k identical connections below in under 1 s and keeps the 500 limit', { retry: 2 }, () => {
    const text = '<Node Name="x" Type="Container">'.repeat(60_000)
      + '<Node Name="s" Type="Connection" Hostname="h.test" Protocol="SSH2"/>'.repeat(30_000);
    const start = performance.now();
    const result = parse(text);
    const ms = performance.now() - start;
    expect(result.candidates).toHaveLength(500);
    expect(result.skipped).toEqual([{ code: 'tooMany', count: 29_500 }]);
    expect(new Set(result.candidates.map((c) => c.key)).size).toBe(500);
    expect(ms).toBeLessThan(1000);
  });

  it('keeps folders at most 32 deep and each segment at most 255 characters', () => {
    const segment = 's'.repeat(300);
    const nested = Array.from({ length: 40 }, () => `<Node Name="${segment}" Type="Container">`).join('');
    const result = parse(`<Connections>${nested}<Node Name="deep" Type="Connection" Hostname="h.test" Protocol="SSH2"/></Connections>`);
    expect(result.candidates).toHaveLength(1);
    const folder = result.candidates[0].folder;
    expect(folder).toHaveLength(32);
    expect(folder.every((s) => s.length === 255)).toBe(true);
  });

  it('truncates a long Id to 1024 characters', () => {
    const result = parse(`<Connections><Node Id="${'i'.repeat(5000)}" Name="a" Type="Connection" Hostname="h.test" Protocol="SSH2"/></Connections>`);
    expect(result.candidates[0].key).toHaveLength(1024);
  });

  it('skips a suffix that is already taken by a real key', () => {
    const result = parse(`<Connections>
  <Node Id="x" Name="a" Type="Connection" Hostname="a.test" Protocol="SSH2"/>
  <Node Id="x" Name="b" Type="Connection" Hostname="b.test" Protocol="SSH2"/>
  <Node Id="x#2" Name="c" Type="Connection" Hostname="c.test" Protocol="SSH2"/>
</Connections>`);
    expect(result.candidates.map((c) => c.key)).toEqual(['x', 'x#2', 'x#2#2']);
  });
});

const GCM_ROOT = 'ConfVersion="2.6" EncryptionEngine="AES" BlockCipherMode="GCM" KdfIterations="1000"';
const SSH = (attrs: string) => `<Node Type="Connection" Hostname="h.test" Protocol="SSH2" ${attrs}/>`;

describe('parseMRemoteNg encrypted files', () => {
  it('reads a namespace-prefixed root', () => {
    const result = parse(`<mrng:Connections xmlns:mrng="http://mremoteng.org" ${GCM_ROOT}>${SSH('Name="a"')}</mrng:Connections>`);
    expect(result.candidates).toHaveLength(1);
  });

  it('takes the cipher params from the root attributes and defaults the missing ones', () => {
    parse(`<Connections ConfVersion="2.6" KdfIterations="2000" EncryptionEngine="AES" BlockCipherMode="GCM">${SSH('Password="enc:x"')}</Connections>`);
    expect(lastFake.opened).toEqual([{ params: { legacy: false, engine: 'AES', mode: 'GCM', iterations: 2000 }, password: 'pw' }]);
    parse(`<Connections ConfVersion="2.6">${SSH('Password="enc:x"')}</Connections>`);
    expect(lastFake.opened[0].params).toEqual({ legacy: false, engine: 'AES', mode: 'GCM', iterations: 1000 });
    parse(`<Connections ConfVersion="2.6" KdfIterations="12x">${SSH('Password="enc:x"')}</Connections>`);
    expect(lastFake.opened[0].params.iterations).toBeNaN();
  });

  it('uses legacy params below 2.6 and reads ConfVersion with a comma', () => {
    parse(`<Connections ConfVersion="2.5">${SSH('Password="enc:x"')}</Connections>`);
    expect(lastFake.opened[0].params).toEqual({ legacy: true, engine: '', mode: '', iterations: 0 });
    parse(`<Connections ConfVersion="2,6">${SSH('Password="enc:x"')}</Connections>`);
    expect(lastFake.opened[0].params.legacy).toBe(false);
  });

  it('accepts both Protected plaintexts and rejects anything else', () => {
    for (const plain of ['ThisIsNotProtected', 'ThisIsProtected']) {
      expect(codeOf(() => parse(`<Connections ${GCM_ROOT} Protected="enc:${plain}"></Connections>`))).toBeUndefined();
    }
    expect(codeOf(() => parse(`<Connections ${GCM_ROOT} Protected="enc:other"></Connections>`))).toBe('core.importMasterPassword');
    expect(codeOf(() => parse(`<Connections ${GCM_ROOT} Protected="garbage"></Connections>`))).toBe('core.importMasterPassword');
  });

  it('skips the Protected check at ConfVersion 1.3 and below', () => {
    expect(codeOf(() => parse('<Connections ConfVersion="1.3" Protected="garbage"></Connections>'))).toBeUndefined();
    expect(lastFake.opened).toHaveLength(0);
  });

  it('keeps the code of an open error and does not turn it into a master password error', () => {
    const run = () => parseMRemoteNg(`<Connections ${GCM_ROOT} Protected="enc:ThisIsNotProtected"></Connections>`, fakeCipher({ openError: new AppError('core.importCipherUnsupported') }).open, 'pw');
    expect(codeOf(run)).toBe('core.importCipherUnsupported');
  });

  it('checks the cipher at the end when blobs exist without Protected, and passes its error through', () => {
    const run = () => parseMRemoteNg(`<Connections ${GCM_ROOT}>${SSH('Password="enc:x"')}</Connections>`, fakeCipher({ openError: new AppError('core.importKdfTooHigh') }).open, 'pw');
    expect(codeOf(run)).toBe('core.importKdfTooHigh');
  });

  it('opens the cipher at most once per call', () => {
    parse(`<Connections ${GCM_ROOT} Protected="enc:ThisIsNotProtected">${SSH('Password="enc:x"')}</Connections>`);
    expect(lastFake.opened).toHaveLength(1);
  });

  it('never opens a cipher for an unencrypted file without passwords', () => {
    const result = parse(`<Connections ${GCM_ROOT}>${SSH('Name="a"')}</Connections>`);
    expect(lastFake.opened).toHaveLength(0);
    expect('secrets' in result).toBe(false);
  });

  it('decrypts the body of a full-file encrypted document', () => {
    const body = `enc:${SSH('Name="inner" Password="enc:pw1"')}`;
    const result = parse(`<mrng:Connections xmlns:mrng="x" ${GCM_ROOT} FullFileEncryption="true" Protected="enc:ThisIsProtected">\n${body}\n</mrng:Connections>`);
    expect(result.candidates.map((c) => c.name)).toEqual(['inner']);
    expect(result.secrets?.blobs.size).toBe(1);
  });

  it('maps a wrong body to importMasterPassword and accepts an empty body', () => {
    expect(codeOf(() => parse(`<Connections ${GCM_ROOT} FullFileEncryption="true">AAAA</Connections>`))).toBe('core.importMasterPassword');
    expect(parse(`<Connections ${GCM_ROOT} FullFileEncryption="true"></Connections>`)).toEqual({ candidates: [], skipped: [] });
  });

  it('decrypts a legacy whole-file document, with or without a BOM', () => {
    for (const lead of ['', '﻿', '﻿  ']) {
      const doc = `${lead}<Connections ConfVersion="2.5">${SSH('Name="old"')}</Connections>`;
      const result = parse(Buffer.from(`enc:${doc}`).toString('base64'));
      expect(result.candidates.map((c) => c.name)).toEqual(['old']);
      expect(lastFake.opened.map((o) => o.params.legacy)).toEqual([true]);
    }
  });

  it('reports a legacy whole file with the wrong password or a non-XML result, and non-base64 text', () => {
    expect(codeOf(() => parse('QUJD'))).toBe('core.importMasterPassword');
    expect(codeOf(() => parse(Buffer.from('enc:plain text').toString('base64')))).toBe('core.importMasterPassword');
    expect(codeOf(() => parse('this is not base64!'))).toBe('core.importUnreadable');
    expect(lastFake.opened).toHaveLength(0);
  });

  it('returns an empty preview for blank text', () => {
    expect(parse('  \n ')).toEqual({ candidates: [], skipped: [] });
  });
});

describe('parseMRemoteNg inheritance, comments and blobs', () => {
  it('resolves Inherit* over two containers, including unnamed ones', () => {
    const inherit = 'InheritUsername="true" InheritPort="true" InheritProtocol="true" InheritPassword="true"';
    const result = parse(`<Connections>
  <Node Type="Container" Name="A" Username="root" Domain="CORP" Port="2200" Protocol="SSH2" Password="enc:a">
    <Node Type="Container" Name="" ${inherit}>
      <Node Type="Container" Name="C" ${inherit}>
        <Node Type="Connection" Name="x" Hostname="h.test" ${inherit}/>
        <Node Type="Connection" Name="y" Hostname="h2.test" Protocol="SSH2" Username="own"/>
      </Node>
    </Node>
  </Node>
</Connections>`);
    expect(result.candidates[0]).toMatchObject({ name: 'x', username: 'root', port: 2200, hasPassword: true, folder: ['A', 'C'] });
    expect(result.candidates[1]).toMatchObject({ name: 'y', username: 'own', port: 22 });
    expect(result.candidates[1].hasPassword).toBeUndefined();
    expect(result.secrets?.blobs).toEqual(new Map([['A/C/x', 'enc:a']]));
  });

  it('turns an inherited RDP protocol into RDP with 3389 and an inherited domain', () => {
    const result = parse('<Connections><Node Type="Container" Name="R" Protocol="RDP" Domain="CORP"><Node Type="Connection" Name="r" Hostname="r.test" InheritProtocol="true" InheritDomain="true"/></Node></Connections>');
    expect(result.candidates[0]).toMatchObject({ protocol: 'rdp', port: 3389, domain: 'CORP' });
  });

  it('ignores the own value when Inherit is set and the parent is empty', () => {
    const result = parse(`<Connections>${SSH('Username="own" InheritUsername="true"')}</Connections>`);
    expect(result.candidates[0].username).toBeUndefined();
  });

  it('reads Descr as a comment, clipped to 1024', () => {
    const result = parse(`<Connections>${SSH(`Descr="${'d'.repeat(2000)}"`)}${SSH('Descr="kurz &amp; gut" Name="b"')}${SSH('Name="c"')}</Connections>`);
    expect(result.candidates[0].comment).toHaveLength(1024);
    expect(result.candidates[1].comment).toBe('kurz & gut');
    expect(result.candidates[2].comment).toBeUndefined();
  });

  it('keeps blobs only for accepted candidates and never reads proxy or gateway passwords', () => {
    const rows = Array.from({ length: 501 }, (_, i) => `<Node Id="k${i}" Type="Connection" Hostname="h${i}.test" Protocol="SSH2" Password="enc:p${i}" VNCProxyPassword="LEAK" RDGatewayPassword="LEAK"/>`).join('');
    const result = parse(`<Connections>${rows}<Node Id="u" Type="Connection" Hostname="v.test" Protocol="VNC" Password="enc:u"/><Node Id="i" Type="Connection" Hostname="bad host" Protocol="SSH2" Password="enc:i"/></Connections>`);
    expect(result.secrets?.blobs.size).toBe(500);
    expect(result.secrets?.blobs.has('k500')).toBe(false);
    expect(result.secrets?.blobs.has('u')).toBe(false);
    expect(result.secrets?.blobs.has('i')).toBe(false);
    expect(JSON.stringify([...(result.secrets?.blobs ?? [])])).not.toContain('LEAK');
  });

  it('keeps a hostile key such as __proto__ in the blob map', () => {
    const result = parse('<Connections><Node Id="__proto__" Type="Connection" Hostname="h.test" Protocol="SSH2" Password="enc:z"/></Connections>');
    expect(result.secrets?.blobs.get('__proto__')).toBe('enc:z');
  });

  it('gives no secrets and no hasPassword when no password is set', () => {
    const result = parse(`<Connections>${SSH('Name="a"')}</Connections>`);
    expect('secrets' in result).toBe(false);
    expect(result.candidates[0]).not.toHaveProperty('hasPassword');
  });
});
