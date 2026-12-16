// Interactive password prompt for `rotate-password`: account-init.mjs --password <tmpfile> <username>. It needs a terminal.
// A password is never accepted through argv, a file or an environment variable; the result is only the hash, written to <tmpfile> as { account } (0600).
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { open, unlink } from 'node:fs/promises';
import { CUSTOM_PASSWORD_MIN, createAccount } from './account-auth.mjs';
let terminal; let muted = false; let created = false; let success = false;
const target = process.argv[3];
try {
  if (process.argv.length !== 5 || process.argv[2] !== '--password' || !target) throw Error('Invalid arguments');
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Interactive terminal required');
  const output = new Writable({ write(chunk, _encoding, done) { if (!muted) process.stdout.write(chunk); done(); } });
  terminal = createInterface({ input: process.stdin, output, terminal: true });
  terminal.on('SIGINT', () => { terminal.close(); });
  muted = true; process.stdout.write(`Neues Serverpasswort für ${process.argv[4]} (mindestens ${CUSTOM_PASSWORD_MIN} Zeichen, NICHT das Vault-Passwort): `);
  const password = await terminal.question(''); process.stdout.write('\nServerpasswort wiederholen: ');
  const repeat = await terminal.question(''); process.stdout.write('\n');
  if (password !== repeat || password.length < CUSTOM_PASSWORD_MIN) throw Error('Mismatch');
  const { algorithm, salt, hash } = await createAccount(process.argv[4], password);
  const handle = await open(target, 'wx', 0o600); created = true;
  try { await handle.writeFile(JSON.stringify({ account: { algorithm, salt, hash } })); await handle.sync(); }
  finally { await handle.close(); }
  success = true;
} catch { console.error('Passwortwechsel fehlgeschlagen. Interaktives Terminal, Benutzernamen, Passwörter (mindestens 20 Zeichen, zweimal gleich) und neuen Dateipfad prüfen.'); process.exitCode = 1; }
finally { terminal?.close(); if (created && !success) await unlink(target).catch(() => {}); }
