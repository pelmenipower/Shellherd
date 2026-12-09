import { AppError } from './errors';
import type { ImportCandidate, ImportPreview, ImportSecrets, ImportSkipCode, MRemoteNgCipher, MRemoteNgCipherFactory, MRemoteNgCipherParams } from './import';
import { MAX_IMPORT_CANDIDATES, validImportHost } from './import';

/**
 * Opening `<Node …>` / `<Node …/>` or closing `</Node>`; no XML library, regex scan only.
 * Tag bodies exclude `<` and `>`, so a failed attempt ends at the next tag: linear time.
 */
const NODE_TAG = /<Node\b([^<>]*?)(\/?)>|<\/Node>/g;
/** Root tag with an optional namespace prefix (`<mrng:Connections …>`). */
const ROOT_TAG = /<(?:[A-Za-z_][\w.-]*:)?Connections\b([^<>]*)>/;
/** Anchored to whitespace, so a word run is scanned once and never restarted mid-run. */
const ATTR = /(?:^|\s)(\w+)="([^"]*)"/g;
/** Only these attributes are read; the proxy, gateway and external-tool passwords never are. */
const READ = new Set([
  'Type', 'Name', 'Id', 'Protocol', 'Hostname', 'Port', 'Username', 'Domain', 'FullFileEncryption',
  'ConfVersion', 'EncryptionEngine', 'BlockCipherMode', 'KdfIterations', 'Protected', 'Password', 'Descr',
  'InheritUsername', 'InheritPassword', 'InheritDomain', 'InheritPort', 'InheritProtocol',
]);
const ENTITY = /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Hostile-file bounds: deeper containers and longer names are cut, not rejected. */
const MAX_FOLDER_DEPTH = 32;
const MAX_SEGMENT = 255;
const MAX_KEY = 1024;
const MAX_COMMENT = 1024;
/** Real blobs are about 100 characters; longer values are ignored so inherited ones cannot blow up the worker reply. */
const MAX_BLOB = 8192;
const LEGACY: MRemoteNgCipherParams = { legacy: true, engine: '', mode: '', iterations: 0 };

export type ParsedMRemoteNg = Omit<ImportPreview, 'source' | 'file'> & { secrets?: ImportSecrets };

/** Values of a node after resolving Inherit<X>="true" through its ancestors. */
interface Frame { username: string; password: string; domain: string; port: string; protocol: string }
const ROOT_FRAME: Frame = { username: '', password: '', domain: '', port: '', protocol: '' };

/**
 * Pure; text of confCons.xml. Password blobs stay encrypted (never decrypted here, never in the candidates).
 * Errors of `open` (unusable cipher or KDF params) pass through; failures of `decrypt` mean core.importMasterPassword.
 */
export function parseMRemoteNg(text: string, open: MRemoteNgCipherFactory, masterPassword: string): ParsedMRemoteNg {
  const trimmed = text.trim();
  if (trimmed === '') return { candidates: [], skipped: [] };

  let cipher: MRemoteNgCipher | undefined;
  let cipherLegacy = false;
  const cipherFor = (params: MRemoteNgCipherParams): MRemoteNgCipher => {
    if (!cipher || cipherLegacy !== params.legacy) {
      cipher = open(params, masterPassword);
      cipherLegacy = params.legacy;
    }
    return cipher;
  };
  // Opens outside the try block, so cipher errors keep their code.
  const decrypt = (params: MRemoteNgCipherParams, blob: string): string => {
    const opened = cipherFor(params);
    try {
      return opened.decrypt(blob);
    } catch {
      throw new AppError('core.importMasterPassword');
    }
  };

  let xml = text;
  if (!trimmed.startsWith('<')) {
    // Legacy whole-file encryption: base64 of the complete document.
    if (!BASE64.test(trimmed)) throw new AppError('core.importUnreadable');
    xml = decrypt(LEGACY, trimmed).replace(/^﻿/, '').trimStart();
    if (!xml.startsWith('<')) throw new AppError('core.importMasterPassword');
  }

  const root = ROOT_TAG.exec(xml);
  const rootAttrs = root ? readAttrs(root[1]) : new Map<string, string>();
  const confVersion = Number((rootAttrs.get('ConfVersion') ?? '').replace(',', '.')) || 0;
  let params = LEGACY;
  if (confVersion >= 2.6) {
    const raw = rootAttrs.get('KdfIterations') ?? '';
    params = {
      legacy: false,
      engine: rootAttrs.get('EncryptionEngine') || 'AES',
      mode: rootAttrs.get('BlockCipherMode') || 'GCM',
      iterations: raw === '' ? 1000 : /^\d{1,9}$/.test(raw) ? Number(raw) : NaN,
    };
  }

  const check = rootAttrs.get('Protected') ?? '';
  if (confVersion > 1.3 && check !== '') {
    // mRemoteNG writes ThisIsProtected when the root node has its own password.
    const plain = decrypt(params, check);
    if (plain !== 'ThisIsNotProtected' && plain !== 'ThisIsProtected') throw new AppError('core.importMasterPassword');
  }

  let scan = xml;
  if (root && rootAttrs.get('FullFileEncryption') === 'true') {
    const start = root.index + root[0].length;
    const end = xml.lastIndexOf('</');
    const body = end > start ? xml.slice(start, end).trim() : '';
    scan = body === '' ? '' : decrypt(params, body);
  }

  const candidates: ImportCandidate[] = [];
  const blobs = new Map<string, string>();
  const skipped = new Map<ImportSkipCode, number>();
  const skip = (code: ImportSkipCode) => skipped.set(code, (skipped.get(code) ?? 0) + 1);
  const keys = new Set<string>();
  // Next free suffix per base, so duplicates never rescan earlier keys.
  const next = new Map<string, number>();
  // Open nodes (named = named container) with their resolved values, and the names of the named containers among them.
  const stack: { named: boolean; frame: Frame }[] = [];
  const folder: string[] = [];

  for (const [whole, attrText, slash] of scan.matchAll(NODE_TAG)) {
    if (whole.startsWith('</')) {
      if (stack.pop()?.named) folder.pop();
      continue;
    }
    const attrs = readAttrs(attrText);
    const type = attrs.get('Type');
    const name = attrs.get('Name') ?? '';
    const resolved = resolveFrame(attrs, stack.length > 0 ? stack[stack.length - 1].frame : ROOT_FRAME);
    // Self-closing nodes have no children, so they never sit on the stack.
    if (slash !== '/') {
      const named = type === 'Container' && name !== '' && folder.length < MAX_FOLDER_DEPTH;
      stack.push({ named, frame: resolved });
      if (named) folder.push(clip(name, MAX_SEGMENT));
    }
    if (type !== 'Connection') continue;

    const candidate = readConnection(attrs, resolved);
    if (typeof candidate === 'string') skip(candidate);
    else if (candidates.length >= MAX_IMPORT_CANDIDATES) skip('tooMany');
    else {
      // Keys must be unique: they identify the selected candidates.
      const base = clip(attrs.get('Id') || [...folder, candidate.name].join('/'), MAX_KEY);
      // The while loop runs only for a real collision with a key already taken.
      let n = next.get(base) ?? 1;
      let key = n === 1 ? base : `${base}#${n}`;
      while (keys.has(key)) key = `${base}#${++n}`;
      next.set(base, n + 1);
      keys.add(key);
      // Only accepted candidates carry a blob.
      const blob = resolved.password;
      if (blob !== '' && blob.length <= MAX_BLOB) {
        candidate.hasPassword = true;
        blobs.set(key, blob);
      }
      candidates.push({ ...candidate, folder: [...folder], key });
    }
  }

  const preview = { candidates, skipped: [...skipped].map(([code, count]) => ({ code, count })) };
  if (blobs.size === 0) return preview;
  // Reject an unusable cipher while reading, not only at commit.
  cipherFor(params);
  return { ...preview, secrets: { params, blobs } };
}

/** Inherit<X>="true" takes the parent's resolved value, otherwise the own attribute. */
function resolveFrame(attrs: Map<string, string>, parent: Frame): Frame {
  const pick = (own: string, inherit: string, inherited: string) => (attrs.get(inherit) === 'true' ? inherited : (attrs.get(own) ?? ''));
  return {
    username: pick('Username', 'InheritUsername', parent.username),
    password: pick('Password', 'InheritPassword', parent.password),
    domain: pick('Domain', 'InheritDomain', parent.domain),
    port: pick('Port', 'InheritPort', parent.port),
    protocol: pick('Protocol', 'InheritProtocol', parent.protocol),
  };
}

/** Cuts to max code units without leaving a lone high surrogate at the end. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/** Attributes of one tag, entities decoded; only the READ names are kept. */
function readAttrs(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  for (const [, name, value] of tag.matchAll(ATTR)) {
    if (READ.has(name)) attrs.set(name, decodeEntities(value));
  }
  return attrs;
}

function decodeEntities(value: string): string {
  return value.replace(ENTITY, (whole, body: string) => {
    if (body[0] !== '#') return NAMED[body];
    const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** A candidate without key and folder, or the skip code for an unsupported or invalid connection. */
function readConnection(attrs: Map<string, string>, resolved: Frame): Omit<ImportCandidate, 'key' | 'folder'> | ImportSkipCode {
  const rdp = resolved.protocol === 'RDP';
  if (!rdp && resolved.protocol !== 'SSH2' && resolved.protocol !== 'SSH1') return 'unsupported';

  const host = attrs.get('Hostname') ?? '';
  if (!validImportHost(host)) return 'invalid';
  const port = readPort(resolved.port, rdp ? 3389 : 22);
  if (port === undefined) return 'invalid';

  const candidate: Omit<ImportCandidate, 'key' | 'folder'> = {
    name: clip(attrs.get('Name') || host, MAX_SEGMENT),
    protocol: rdp ? 'rdp' : 'ssh',
    host,
    port,
    forwards: [],
    notes: [],
  };
  if (resolved.username) candidate.username = resolved.username;
  if (rdp && resolved.domain) candidate.domain = resolved.domain;
  const comment = clip(attrs.get('Descr') ?? '', MAX_COMMENT);
  if (comment) candidate.comment = comment;
  return candidate;
}

/** Empty or missing Port means the default; anything else must be 1–65535. */
function readPort(raw: string | undefined, fallback: number): number | undefined {
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) return undefined;
  const port = Number(raw);
  return port >= 1 && port <= 65535 ? port : undefined;
}
