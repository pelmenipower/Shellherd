import { describe, expect, it, vi } from 'vitest';
import { renameWithRetry, renameWithRetrySync } from './rename-retry';

const failure = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code });

describe('renameWithRetry', () => {
  it('retries a rename that a virus scanner briefly blocks on Windows', async () => {
    const rename = vi.fn()
      .mockRejectedValueOnce(failure('EPERM'))
      .mockRejectedValueOnce(failure('EBUSY'))
      .mockRejectedValueOnce(failure('EACCES'))
      .mockResolvedValueOnce(undefined);
    const wait = vi.fn(async () => {});
    await renameWithRetry('a.tmp', 'a', { rename, wait, platform: 'win32' });
    expect(rename).toHaveBeenCalledTimes(4);
    expect(wait).toHaveBeenCalledTimes(3);
  });

  it('gives up after the last attempt and throws the lock error', async () => {
    const rename = vi.fn().mockRejectedValue(failure('EPERM'));
    const wait = vi.fn(async () => {});
    await expect(renameWithRetry('a.tmp', 'a', { rename, wait, platform: 'win32' })).rejects.toMatchObject({ code: 'EPERM' });
    expect(rename).toHaveBeenCalledTimes(10);
  });

  it('never retries other errors or other platforms', async () => {
    const missing = vi.fn().mockRejectedValue(failure('ENOENT'));
    await expect(renameWithRetry('a.tmp', 'a', { rename: missing, wait: async () => {}, platform: 'win32' })).rejects.toMatchObject({ code: 'ENOENT' });
    expect(missing).toHaveBeenCalledTimes(1);
    const linux = vi.fn().mockRejectedValue(failure('EPERM'));
    await expect(renameWithRetry('a.tmp', 'a', { rename: linux, wait: async () => {}, platform: 'linux' })).rejects.toMatchObject({ code: 'EPERM' });
    expect(linux).toHaveBeenCalledTimes(1);
  });
});

describe('renameWithRetrySync', () => {
  it('retries a blocked rename on Windows and then succeeds', () => {
    let calls = 0;
    const rename = vi.fn(() => { calls += 1; if (calls < 3) throw failure('EPERM'); });
    const wait = vi.fn();
    renameWithRetrySync('a.tmp', 'a', { rename, wait, platform: 'win32' });
    expect(rename).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);
  });

  it('gives up after the last attempt', () => {
    const rename = vi.fn(() => { throw failure('EBUSY'); });
    expect(() => renameWithRetrySync('a.tmp', 'a', { rename, wait: () => {}, platform: 'win32' })).toThrow('EBUSY');
    expect(rename).toHaveBeenCalledTimes(10);
  });

  it('never retries other errors or other platforms', () => {
    const missing = vi.fn(() => { throw failure('ENOENT'); });
    expect(() => renameWithRetrySync('a.tmp', 'a', { rename: missing, wait: () => {}, platform: 'win32' })).toThrow('ENOENT');
    expect(missing).toHaveBeenCalledTimes(1);
    const linux = vi.fn(() => { throw failure('EPERM'); });
    expect(() => renameWithRetrySync('a.tmp', 'a', { rename: linux, wait: () => {}, platform: 'linux' })).toThrow('EPERM');
    expect(linux).toHaveBeenCalledTimes(1);
  });
});
