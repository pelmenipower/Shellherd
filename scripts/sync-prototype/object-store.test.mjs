import { createHash } from 'node:crypto';
import { chmod, link, mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it as linuxIt } from 'vitest';
import { createObjectStore } from './object-store.mjs';
// The store relies on Linux permissions, nlink and directory fsync.
const it = linuxIt.runIf(process.platform === 'linux');
const MAX = 1024 * 1024;
const sha = data => createHash('sha256').update(data).digest('hex');
const validate = wire => { if (wire.startsWith('bad')) throw Object.assign(Error('bad wire'), { status: 400 }); };
const status = promise => promise.then(() => 0, error => error.status);
async function scratch(task) {
  const dir = await mkdtemp(join(tmpdir(), 'shellherd-store-'));
  try { await task(join(dir, 'objects')); } finally { await rm(dir, { recursive: true, force: true }); }
}
const open = (directory, extra = {}) => createObjectStore({ directory, validateStored: validate, ...extra });

it('creates the directory 0700, stores and reads objects', async () => {
  await scratch(async directory => {
    const store = await open(directory); expect((await stat(directory)).mode & 0o777).toBe(0o700);
    const first = await store.put('hello'); expect(first).toEqual({ id: sha('hello'), created: true });
    expect(await store.put('hello')).toEqual({ id: sha('hello'), created: false });
    expect(store.has(first.id)).toBe(true); expect(store.list()).toEqual([first.id]); expect(await store.read(first.id)).toBe('hello');
    expect(store.usage()).toEqual({ objects: 1, bytes: 5 }); expect((await stat(join(directory, first.id + '.blob'))).mode & 0o777).toBe(0o600);
    expect(await status(store.read('f'.repeat(64)))).toBe(404);
    await store.close();
    expect((await open(directory)).list()).toEqual([first.id]);
  });
});

it('validates stored wires and refuses oversized ones', async () => {
  await scratch(async directory => {
    const store = await open(directory);
    expect(await status(store.put('bad object'))).toBe(400);
    expect(await status(store.put('x'.repeat(MAX + 1)))).toBe(413);
    expect(await status(store.put(''))).toBe(413);
    expect((await store.put('x'.repeat(MAX))).created).toBe(true);
  });
});

it('enforces 100 objects and 32 MiB with 507', async () => {
  await scratch(async directory => {
    const store = await open(directory);
    for (let i = 0; i < 100; i++) await store.put('o' + i);
    expect(await status(store.put('one too many'))).toBe(507);
    expect((await store.put('o5')).created).toBe(false);
    const big = await open(join(directory, '..', 'big'));
    for (let i = 0; i < 32; i++) await big.put(String(i).padStart(2, '0') + 'x'.repeat(MAX - 2));
    expect(await status(big.put('y'))).toBe(507);
  });
});

it('answers 409 while an operation runs', async () => {
  await scratch(async directory => {
    const store = await open(directory); const id = (await store.put('keep')).id;
    const first = store.put('a'.repeat(MAX)); const second = store.put('second'); const third = store.remove(id);
    // Settle all three at once: awaiting them one by one leaves the later rejections unhandled for a while.
    expect(await Promise.all([status(first), status(second), status(third)])).toEqual([0, 409, 409]);
    expect(await status(store.remove('f'.repeat(64)))).toBe(404);
    await store.remove(id); expect(store.has(id)).toBe(false);
  });
});

it('quarantines unreadable objects: skipped, removable, not listed', async () => {
  await scratch(async directory => {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const good = sha('fine'); await writeFile(join(directory, good + '.blob'), 'fine', { mode: 0o600 });
    const corrupt = sha('other'); await writeFile(join(directory, corrupt + '.blob'), 'different content', { mode: 0o600 });
    const loose = sha('loose'); await writeFile(join(directory, loose + '.blob'), 'loose', { mode: 0o600 }); await chmod(join(directory, loose + '.blob'), 0o644);
    const linked = sha('linked'); await writeFile(join(directory, linked + '.blob'), 'linked', { mode: 0o600 }); await link(join(directory, linked + '.blob'), join(directory, '..', 'extra-link'));
    const rejected = 'bad wire'; await writeFile(join(directory, sha(rejected) + '.blob'), rejected, { mode: 0o600 });
    const store = await open(directory);
    expect(store.list()).toEqual([good]); expect(store.usage()).toEqual({ objects: 1, bytes: 4 });
    expect(await status(store.read(corrupt))).toBe(404);
    await store.remove(corrupt); expect(await status(store.remove(corrupt))).toBe(404);
    expect((await readdir(directory)).includes(corrupt + '.blob')).toBe(false);
  });
});

it('sweeps temp files older than one hour and keeps newer ones', async () => {
  await scratch(async directory => {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const names = ['a'.repeat(32) + '.tmp', 'b'.repeat(32) + '.devices-tmp', 'c'.repeat(32) + '.access-tmp', 'd'.repeat(32) + '.tmp'];
    for (const name of names) await writeFile(join(directory, name), 'x', { mode: 0o600 });
    const old = new Date(Date.now() - 2 * 3600_000); for (const name of names.slice(0, 3)) await utimes(join(directory, name), old, old);
    await open(directory);
    expect(await readdir(directory)).toEqual([names[3]]);
  });
});

it('skips devices.json and access.json and refuses unknown files and over 256 entries', async () => {
  await scratch(async directory => {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(join(directory, 'devices.json'), '{}', { mode: 0o600 }); await writeFile(join(directory, 'access.json'), '{}', { mode: 0o600 });
    expect((await open(directory)).list()).toEqual([]);
    await writeFile(join(directory, 'stranger.txt'), 'x'); await expect(open(directory)).rejects.toMatchObject({ status: 500 });
    await rm(join(directory, 'stranger.txt'));
    for (let i = 0; i < 255; i++) await writeFile(join(directory, String(i).padStart(32, '0') + '.tmp'), 'x');
    await expect(open(directory)).rejects.toMatchObject({ status: 500 });
  });
});

it('refuses a directory open to group or others', async () => {
  await scratch(async directory => {
    await mkdir(directory, { recursive: true }); await chmod(directory, 0o755);
    await expect(open(directory)).rejects.toMatchObject({ status: 500 });
  });
});

it('reports healthy after normal writes', async () => {
  await scratch(async directory => {
    const store = await open(directory);
    expect(() => store.assertHealthy()).not.toThrow();
    expect((await store.put('fine')).created).toBe(true);
  });
});

it('close waits for the running operation, then every operation is 404', async () => {
  await scratch(async directory => {
    const store = await open(directory);
    const running = store.put('a'.repeat(MAX)); const closing = store.close(); let closedBeforeWrite = true;
    const written = await running.then(() => { closedBeforeWrite = false; return true; }); await closing;
    expect(written).toBe(true); expect(closedBeforeWrite).toBe(false);
    expect(await readFile(join(directory, sha('a'.repeat(MAX)) + '.blob'), 'utf8')).toHaveLength(MAX);
    expect(await status(store.put('later'))).toBe(404); expect(await status(store.read(sha('a'.repeat(MAX))))).toBe(404); expect(await status(store.remove('x'))).toBe(404);
    await store.close();
  });
});
