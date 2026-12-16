import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./account-init.mjs', import.meta.url));

function run(args, env = {}) {
  const result = spawnSync(process.execPath, [script, ...args], { stdio: ['pipe', 'pipe', 'pipe'], input: '', encoding: 'utf8', env: { ...process.env, ...env } });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
const tmp = () => mkdtempSync(join(tmpdir(), 'shellherd-init-'));

// The prompt needs a terminal; everything that does not need one is checked here. The hash handover is covered in server-main.test.mjs through setPassword.
describe('account-init (rotate-password prompt)', () => {
  it('refuses without a terminal and creates no file', () => {
    const dir = tmp();
    try {
      const result = run(['--password', join(dir, 'x.password-setup'), 'operator']);
      expect(result.status).toBe(1);
      expect(readdirSync(dir)).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each([[[]], [['--password']], [['--password', 'file']], [['--generated', 'a', 'b']], [['--password', 'file', 'a', 'b']], [['file', '--generated', 'op']]])('rejects the script arguments %j', args => {
    const dir = tmp();
    try {
      const result = run(args.map(arg => (arg === 'file' ? join(dir, 'x.password-setup') : arg)));
      expect(result.status).toBe(1);
      expect(readdirSync(dir)).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('never reads the environment, accepts no generated mode and writes only the hash', () => {
    const source = readFileSync(script, 'utf8');
    expect(source).not.toContain('process.env');
    expect(source).not.toContain('generatePassword');
    expect(source).toContain('{ account: { algorithm, salt, hash } }');
  });
});
