import type { ImportSource } from '../shared/import';
import { MREMOTENG_DEFAULT_PASSWORD } from '../shared/import';
import { parseMRemoteNg } from '../shared/import-mremoteng';
import type { ParsedMRemoteNg } from '../shared/import-mremoteng';
import { parseOpenSshConfig } from '../shared/import-openssh';
import { parsePuttyReg } from '../shared/import-putty';
import { parseWinScp } from '../shared/import-winscp';
import { openMRemoteNgCipher } from './import-mremoteng-crypto';

/** Pure parser dispatch; runs inside the import worker, see import-worker.ts. Only mRemoteNG can return secrets. */
export function parseImport(source: ImportSource, text: string, home: string, masterPassword: string = MREMOTENG_DEFAULT_PASSWORD): ParsedMRemoteNg {
  switch (source) {
    case 'openssh': return parseOpenSshConfig(text, home);
    case 'putty': return parsePuttyReg(text);
    case 'winscp': return parseWinScp(text);
    case 'mremoteng': return parseMRemoteNg(text, openMRemoteNgCipher, masterPassword);
  }
}
