// Ciphertext object store of one user directory: content-addressed *.blob files, hard limits, quarantine for unreadable files.
// Extracted from server.mjs; the server passes the wire validation (`validateStored`), so this module knows no protocol.
import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, lstat, open, readdir, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
const MAX = 1024 * 1024; const MAX_OBJECTS = 100; const MAX_TOTAL = 32 * MAX; const MAX_FILES = 256; const TEMP_AGE_MS = 3600_000;
const sha = data => createHash('sha256').update(data).digest('hex');
function check(ok, status = 400) { if (!ok) { const error = Error('Request rejected'); error.status = status; throw error; } }
const withStatus = (error, status) => { if (error?.status === undefined) error.status = status; return error; };

export async function createObjectStore({ directory, validateStored, clock = Date.now }) {
  check(typeof directory === 'string' && typeof validateStored === 'function' && typeof clock === 'function');
  const objects = new Map(); const quarantined = new Set(); let total = 0; let busy = false; let uncertain = false; let closed = false;
  const running = new Set();
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const dirStat = await lstat(directory);
  check(dirStat.isDirectory() && !dirStat.isSymbolicLink() && (dirStat.mode & 0o077) === 0, 500);
  async function readObject(id) {
    const handle = await open(join(directory, id + '.blob'), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await handle.stat(); check(stat.isFile() && stat.nlink === 1 && stat.size <= MAX && (stat.mode & 0o077) === 0, 500);
      const data = Buffer.alloc(MAX + 1); let used = 0;
      while (used < data.length) { const read = await handle.read(data, used, data.length - used, used); if (!read.bytesRead) break; used += read.bytesRead; }
      check(used <= MAX, 500); const wire = data.subarray(0, used).toString('utf8'); check(sha(wire) === id, 500);
      try { validateStored(wire); } catch (error) { throw withStatus(error, 500); }
      return wire;
    } finally { await handle.close(); }
  }
  async function syncDirectory() { const dir = await open(directory, 'r'); try { await dir.sync(); } finally { await dir.close(); } }
  // Startup care: stale temp files (older than 1 h) are removed before the file count is checked.
  for (const file of await readdir(directory)) {
    if (!/^[a-f0-9]{32}\.(tmp|devices-tmp|access-tmp)$/.test(file)) continue;
    try {
      const stat = await lstat(join(directory, file));
      if (stat.isFile() && clock() - stat.mtimeMs > TEMP_AGE_MS) await unlink(join(directory, file));
    } catch { /* best effort */ }
  }
  const files = await readdir(directory); check(files.length <= MAX_FILES, 500);
  for (const file of files) {
    if (file === 'access.json' || file === 'devices.json') continue;
    if (!/^[a-f0-9]{64}\.blob$/.test(file)) { check(file.endsWith('.tmp') || file.endsWith('.access-tmp') || file.endsWith('.devices-tmp'), 500); continue; }
    const id = file.slice(0, -5); let wire;
    try { wire = await readObject(id); } catch { console.error(`Skipping unreadable object ${file}`); quarantined.add(id); continue; }
    objects.set(id, Buffer.byteLength(wire)); total += Buffer.byteLength(wire);
  }
  check(objects.size <= MAX_OBJECTS && total <= MAX_TOTAL, 500);
  /** Every operation runs tracked, so close() can wait for it; after close each one is a 404. */
  async function track(task) {
    check(!closed, 404);
    const promise = Promise.resolve().then(task); running.add(promise);
    try { return await promise; } finally { running.delete(promise); }
  }
  return {
    list() { return [...objects.keys()].sort(); },
    has(id) { return objects.has(id); },
    usage() { return { objects: objects.size, bytes: total }; },
    assertHealthy() { check(!uncertain, 503); },
    read(id) { return track(async () => { check(objects.has(id), 404); return readObject(id); }); },
    put(wire) {
      return track(async () => {
        check(typeof wire === 'string'); const bytes = Buffer.byteLength(wire); check(bytes > 0 && bytes <= MAX, 413);
        try { validateStored(wire); } catch (error) { throw withStatus(error, 400); }
        const id = sha(wire);
        if (objects.has(id)) return { id, created: false };
        check(!uncertain, 503); check(!busy, 409); check(objects.size < MAX_OBJECTS && total + bytes <= MAX_TOTAL, 507); busy = true;
        let renamed = false; const temporary = join(directory, randomBytes(16).toString('hex') + '.tmp');
        try {
          const handle = await open(temporary, 'wx', 0o600);
          try { await handle.writeFile(wire); await handle.sync(); } finally { await handle.close(); }
          await rename(temporary, join(directory, id + '.blob')); renamed = true;
          await syncDirectory();
          objects.set(id, bytes); total += bytes; return { id, created: true };
        } catch (error) { if (renamed) uncertain = true; throw error; }
        finally { busy = false; await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
      });
    },
    remove(id) {
      return track(async () => {
        check(!uncertain, 503); check(!busy, 409); check(objects.has(id) || quarantined.has(id), 404); busy = true;
        try {
          await unlink(join(directory, id + '.blob')).catch(error => { if (error.code !== 'ENOENT') throw error; });
          // Skipped (unreadable) objects are removable too, so they do not hold a file slot forever.
          if (objects.has(id)) { total -= objects.get(id); objects.delete(id); } else quarantined.delete(id);
          try { await syncDirectory(); } catch (error) { uncertain = true; throw error; }
        } finally { busy = false; }
      });
    },
    async close() { closed = true; while (running.size) await Promise.allSettled([...running]); },
  };
}
