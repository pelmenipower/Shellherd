import { describe, expect, it, vi } from 'vitest';
import { renameWithRetry } from './rename-retry';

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
