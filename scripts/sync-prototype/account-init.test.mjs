import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync, existsSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./account-init.mjs', import.meta.url));
const main = fileURLToPath(new URL('../../server/main.mjs', import.meta.url));
const USAGE = 'Usage: init [--generated <username>]';

function run(file, args, env = {}) {
  const result = spawnSync(process.execPath, [file, ...args], { stdio: ['pipe', 'pipe', 'pipe'], input: '', encoding: 'utf8', env: { ...process.env, ...env } });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
const tmp = () => mkdtempSync(join(tmpdir(), 'shellherd-init-'));
const mode = path => statSync(path).mode & 0o777;

describe.runIf(process.platform === 'linux')('account-init --generated', () => {
  it('creates a generated account without a terminal', () => {
    const dir = tmp();
    try {
      const target = join(dir, 'server.json');
      const result = run(script, [target, '--generated', 'shellherd']);
      expect(result.status).toBe(0);
      expect(mode(target)).toBe(0o600);
      expect(mode(join(dir, 'initial-password.txt'))).toBe(0o600);
      const config = JSON.parse(readFileSync(target, 'utf8'));
      expect(config.passwordPolicy).toBe('generated');
      expect(config.account.username).toBe('shellherd');
      const password = readFileSync(join(dir, 'initial-password.txt'), 'utf8').trim();
      expect(password).toMatch(/^[A-HJ-NP-Za-km-z2-9]{24}$/);
      expect(result.stdout.includes(password) || result.stderr.includes(password)).toBe(false);
      expect(readFileSync(target, 'utf8').includes(password)).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each(['a b', '', 'x'.repeat(65)])('rejects the invalid name %j without creating files', name => {
    const dir = tmp();
    try {
      const result = run(script, [join(dir, 'server.json'), '--generated', name]);
      expect(result.status).toBe(1);
      expect(readdirSync(dir)).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('refuses a second run and leaves the files untouched', () => {
    const dir = tmp();
    try {
      const target = join(dir, 'server.json');
      expect(run(script, [target, '--generated', 'shellherd']).status).toBe(0);
      const before = [readFileSync(target), readFileSync(join(dir, 'initial-password.txt'))];
      expect(run(script, [target, '--generated', 'other']).status).toBe(1);
      expect(readFileSync(target).equals(before[0])).toBe(true);
      expect(readFileSync(join(dir, 'initial-password.txt')).equals(before[1])).toBe(true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each([['--generated'], ['--generated', 'a', 'b'], ['--other', 'a']])('rejects the script arguments %j', (...args) => {
    const dir = tmp();
    try {
      const result = run(script, [join(dir, 'server.json'), ...args]);
      expect(result.status).toBe(1);
      expect(readdirSync(dir)).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('is wired through server/main.mjs', () => {
    const dir = tmp(); chmodSync(dir, 0o700);
    try {
      const env = { SHELLHERD_SERVER_DATA: dir };
      const bad = [['init', '--generated'], ['init', '--generated', 'a', 'b'], ['init', 'x', 'y'], ['init', 'foo'], ['rotate-password', '--generated', 'x']];
      for (const args of bad) {
        const result = run(main, args, env);
        expect(result.status, args.join(' ')).toBe(1);
        if (args[0] === 'init') expect(result.stderr).toContain(USAGE);
        expect(existsSync(join(dir, 'server.json'))).toBe(false);
      }
      const ok = run(main, ['init', '--generated', 'op'], env);
      expect(ok.status).toBe(0);
      expect(JSON.parse(readFileSync(join(dir, 'server.json'), 'utf8')).account.username).toBe('op');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('never reads the environment', () => {
    expect(readFileSync(script, 'utf8')).not.toContain('process.env');
  });
});
