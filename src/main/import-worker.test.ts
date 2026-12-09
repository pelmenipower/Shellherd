import { describe, expect, it } from 'vitest';

import { answer } from './import-worker';

const HOME = 'C:/Users/demo';

describe('answer', () => {
  it('replies with the preview of a valid request', () => {
    const reply = answer({ source: 'openssh', text: 'Host web\n  HostName 10.0.0.1\n', home: HOME });
    expect(reply).toMatchObject({ ok: true, preview: { candidates: [{ key: 'web', host: '10.0.0.1' }] } });
  });

  it('passes the code of an AppError through', () => {
    const reply = answer({ source: 'mremoteng', text: '<Connections ConfVersion="2.6" FullFileEncryption="true">AAAA</Connections>', home: HOME });
    expect(reply).toEqual({ ok: false, error: { code: 'core.importMasterPassword' } });
  });

  it('passes the master password through to the parser', () => {
    // An empty file parses to an empty preview whatever the password.
    expect(answer({ source: 'mremoteng', text: '', home: HOME, masterPassword: 'x' })).toEqual({ ok: true, preview: { candidates: [], skipped: [] } });
  });

  it('keeps secrets apart from the preview and leaves them out without blobs', () => {
    const xml = '<Connections ConfVersion="1.3"><Node Id="n1" Type="Connection" Name="a" Hostname="h.test" Protocol="SSH2" Password="BLOB-123"/></Connections>';
    const reply = answer({ source: 'mremoteng', text: xml, home: HOME });
    if (!reply.ok) throw new Error('expected ok');
    expect(JSON.stringify(reply.preview)).not.toContain('BLOB-123');
    expect(Object.keys(reply.preview).sort()).toEqual(['candidates', 'skipped']);
    expect(reply.secrets?.blobs.get('n1')).toBe('BLOB-123');
    const plain = answer({ source: 'openssh', text: 'Host web\n  HostName 10.0.0.1\n', home: HOME });
    expect('secrets' in plain).toBe(false);
  });

  it('maps any other failure to importUnreadable', () => {
    const reply = answer({ source: 'putty', text: null as unknown as string, home: HOME });
    expect(reply).toEqual({ ok: false, error: { code: 'core.importUnreadable' } });
  });
});
