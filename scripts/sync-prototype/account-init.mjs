// Account setup: interactive, or --generated <username> without a terminal. A password is never accepted through argv or environment variables.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import { CUSTOM_PASSWORD_MIN, createAccount, generatePassword, writeInitialPassword } from './account-auth.mjs';
let terminal; let muted = false; let created = false; let success = false; let passwordFile = null;
const target = process.argv[2];
const generatedMode = process.argv.length === 5 && process.argv[3] === '--generated';
try {
  if (!target || !(process.argv.length === 3 || generatedMode)) throw Error('Invalid arguments');
  if (!generatedMode && (!process.stdin.isTTY || !process.stdout.isTTY)) throw Error('Interactive terminal required');
  let username; let useGenerated; let password;
  if (generatedMode) {
    username = process.argv[4]; useGenerated = true; password = generatePassword();
  } else {
    const output = new Writable({ write(chunk, _encoding, done) { if (!muted) process.stdout.write(chunk); done(); } });
    terminal = createInterface({ input: process.stdin, output, terminal: true });
    terminal.on('SIGINT', () => { terminal.close(); });
    username = await terminal.question('Server-Benutzername: ');
    useGenerated = !/^n/i.test((await terminal.question('Generiertes Passwort verwenden? [J/n] ')).trim());
    if (useGenerated) {
      password = generatePassword();
    } else {
      muted = true; process.stdout.write('Serverpasswort (mindestens 20 Zeichen, NICHT das Vault-Passwort): ');
      password = await terminal.question(''); process.stdout.write('\nServerpasswort wiederholen: ');
      const repeat = await terminal.question(''); process.stdout.write('\n');
      if (password !== repeat || password.length < CUSTOM_PASSWORD_MIN) throw Error('Mismatch');
    }
  }
  const account = await createAccount(username, password);
  const handle = await open(target, 'wx', 0o600); created = true;
  if (useGenerated) {
    // The generated password never goes to stdout (container logs, scrollback): it lands in a 0600 file next to the config.
    // Written only after the exclusive create succeeded, so a repeated init cannot replace the live account's file.
    passwordFile = await writeInitialPassword(target, password);
    process.stdout.write(`Serverpasswort liegt in ${passwordFile} (nur für dich lesbar). Die Datei wird nach der ersten Geräteanmeldung gelöscht.\n`);
  }
  try { await handle.writeFile(JSON.stringify({ serverId: randomBytes(32).toString('hex'), namespace: randomBytes(16).toString('hex'), passwordPolicy: useGenerated ? 'generated' : 'custom', account })); await handle.sync(); }
  finally { await handle.close(); }
  success = true; console.log('Serverkonfiguration mit Passwort-Hash erstellt. Keine Vault-Schlüssel gespeichert.');
} catch { console.error(generatedMode ? 'Einrichtung fehlgeschlagen. Benutzernamen (1–64 Zeichen: Buchstaben, Ziffern, _ . -) und neuen Dateipfad prüfen.' : 'Einrichtung fehlgeschlagen. Interaktives Terminal, Benutzernamen, Passwörter und neuen Dateipfad prüfen.'); process.exitCode = 1; }
finally { terminal?.close(); if (created && !success) await unlink(target).catch(() => {}); if (passwordFile && !success) await unlink(passwordFile).catch(() => {}); }
