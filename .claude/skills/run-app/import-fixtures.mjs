// Synthetic import sources for the demo: OpenSSH config, PuTTY and WinSCP registry exports, mRemoteNG files.
// Only made-up hosts, names and passwords; the mRemoteNG files are really AES-GCM encrypted at write time.
import fs from 'node:fs';
import path from 'node:path';
import { createCipheriv, createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';

const PUTTY = String.raw`HKEY_CURRENT_USER\Software\SimonTatham\PuTTY\Sessions`;
const WINSCP = String.raw`HKEY_CURRENT_USER\Software\Martin Prikryl\WinSCP 2\Sessions`;

const SSH_CONFIG = `# Synthetic demo data only
Host *
    User demo

Host web-01
    HostName 127.0.0.1
    Port 2222

Host build-01
    HostName 10.20.0.11
    IdentityFile ~/.ssh/id_ed25519

Host db-01
    ProxyJump build-01
    LocalForward 15433 db-internal:5432

Host legacy
    ProxyJump a,b

Host *.internal
    ServerAliveInterval 60
Include config.d/*

Match host x
    Port 2200
`;

const PUTTY_REG = String.raw`Windows Registry Editor Version 5.00

[${PUTTY}\Default%20Settings]
"Protocol"="ssh"

[${PUTTY}\router]
"Protocol"="telnet"
"HostName"="router.demo"
"PortNumber"=dword:00000017

[${PUTTY}\jenkins]
"Protocol"="ssh"
"HostName"="jenkins.demo"
"PortNumber"=dword:00000016
"UserName"="demo"
"PublicKeyFile"="C:\\Users\\demo\\.ssh\\jenkins.ppk"

[${PUTTY}\monitoring]
"Protocol"="ssh"
"HostName"="monitoring.demo"
"PortNumber"=dword:00000016
"PortForwardings"="L3000=localhost:3000"

[${PUTTY}\web%2001]
"Protocol"="ssh"
"HostName"="web01.demo"
"PortNumber"=dword:00000016
"UserName"="demo"
`;

const WINSCP_REG = String.raw`Windows Registry Editor Version 5.00

[${WINSCP}\Default%20Settings]
"FSProtocol"=dword:00000002

[${WINSCP}\Prod%2Ffiles-02]
"FSProtocol"=dword:00000002
"HostName"="files-02.demo"
"PortNumber"=dword:00000016
"UserName"="demo"

[${WINSCP}\legacy-scp]
"FSProtocol"=dword:00000000
"HostName"="legacy-scp.demo"
"PortNumber"=dword:00000016
"UserName"="demo"

[${WINSCP}\ftp-site]
"FSProtocol"=dword:00000005
"HostName"="ftp.demo"
"PortNumber"=dword:00000015

[${WINSCP}\behind-tunnel]
"FSProtocol"=dword:00000002
"HostName"="db-internal.demo"
"PortNumber"=dword:00000016
"Tunnel"=dword:00000001
"TunnelHostName"="internal-01.demo"
`;

// mRemoteNG 1.77 AES-GCM: salt[16] | nonce[16] | ciphertext | tag[16], key = PBKDF2-SHA1(password, salt, 1000), AAD = salt.
const KDF_ITERATIONS = 1000;
const encryptBlob = (text, password) => {
  const salt = randomBytes(16);
  const nonce = randomBytes(16);
  const cipher = createCipheriv('aes-256-gcm', pbkdf2Sync(password, salt, KDF_ITERATIONS, 32, 'sha1'), nonce, { authTagLength: 16 });
  cipher.setAAD(salt);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([salt, nonce, body, cipher.getAuthTag()]).toString('base64');
};

// Builds a full-file encrypted confCons.xml; password blobs are encrypted per node, then the whole body again.
function confCons(password, protectedText) {
  const pw = value => encryptBlob(value, password);
  const nodes = `<Node Name="Kunden" Type="Container" Expanded="true" Id="5b1f6c2e-4a10-4d7e-9a11-000000000001">
<Node Name="kunde-ssh" Type="Connection" Id="5b1f6c2e-4a10-4d7e-9a11-000000000002" Hostname="ssh.kunde.demo" Protocol="SSH2" Port="22" Username="demo" Password="${pw('demo-ssh-pw')}" />
<Node Name="kunde-rdp" Type="Connection" Id="5b1f6c2e-4a10-4d7e-9a11-000000000003" Hostname="rdp.kunde.demo" Protocol="RDP" Port="3389" Username="demo" Domain="KUNDE" Password="${pw('demo-rdp-pw')}" />
<Node Name="vnc-kunde" Type="Connection" Id="5b1f6c2e-4a10-4d7e-9a11-000000000004" Hostname="vnc.kunde.demo" Protocol="VNC" Port="5900" />
</Node>`;
  return `<?xml version="1.0" encoding="utf-8"?>
<mrng:Connections xmlns:mrng="http://mremoteng.org" Name="Connections" Export="false" EncryptionEngine="AES" BlockCipherMode="GCM" KdfIterations="${KDF_ITERATIONS}" FullFileEncryption="true" Protected="${encryptBlob(protectedText, password)}" ConfVersion="2.6">${encryptBlob(nodes, password)}</mrng:Connections>
`;
}

// Synthetic known_hosts: deterministic made-up keys, one line per parser case (see haertung research 6.0).
const bytes = (label, length) => Buffer.concat([0, 1, 2, 3, 4].map(i => createHash('sha512').update(`${label}:${i}`).digest())).subarray(0, length);
const sshString = value => { const head = Buffer.alloc(4); const body = Buffer.from(value); head.writeUInt32BE(body.length); return Buffer.concat([head, body]); };
const keyBlob = (type, ...parts) => Buffer.concat([sshString(type), ...parts.map(sshString)]).toString('base64');
const ed25519 = label => keyBlob('ssh-ed25519', bytes(label, 32));
const SALT = bytes('salt', 20);
const KNOWN_HOSTS = [
  '# Synthetic demo data only',
  `build-01,10.20.0.11 ssh-ed25519 ${ed25519('build-01')} demo`,
  `[db-01]:2200 ecdsa-sha2-nistp256 ${keyBlob('ecdsa-sha2-nistp256', 'nistp256', Buffer.concat([Buffer.from([4]), bytes('db-01', 64)]))}`,
  `|1|${SALT.toString('base64')}|${createHmac('sha1', SALT).update('legacy-01').digest('base64')} ssh-ed25519 ${ed25519('legacy-01')}`,
  `[127.0.0.1]:2222 ssh-ed25519 ${ed25519('demo-conflict')}`,
  `@revoked * ssh-rsa ${keyBlob('ssh-rsa', Buffer.from([1, 0, 1]), Buffer.concat([Buffer.from([0]), bytes('revoked', 256)]))}`,
  `@cert-authority *.example.internal ssh-ed25519 ${ed25519('ca')}`,
  `*.internal ssh-ed25519 ${ed25519('pattern')}`,
  'web-02 ssh-ed25519 !!!notbase64',
].join('\n') + '\n';

// reg export writes UTF-16LE with a BOM and CRLF line endings
function regBytes(text) {
  const crlf = text.split(/\r?\n/).join('\r\n');
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(crlf, 'utf16le')]);
}

// Writes the demo import sources into dir and returns their paths.
export function writeImportFixtures(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const files = {
    sshConfig: path.join(dir, 'ssh_config'),
    puttyReg: path.join(dir, 'putty.reg'),
    winscpReg: path.join(dir, 'winscp.reg'),
    confCons: path.join(dir, 'confCons.xml'),
    confConsMaster: path.join(dir, 'confCons-master.xml'),
    knownHosts: path.join(dir, 'known_hosts'),
  };
  fs.writeFileSync(files.sshConfig, SSH_CONFIG, 'utf8');
  fs.writeFileSync(files.knownHosts, KNOWN_HOSTS, 'utf8');
  fs.writeFileSync(files.puttyReg, regBytes(PUTTY_REG));
  fs.writeFileSync(files.winscpReg, regBytes(WINSCP_REG));
  fs.writeFileSync(files.confCons, confCons('mR3m', 'ThisIsNotProtected'), 'utf8');
  fs.writeFileSync(files.confConsMaster, confCons('demo-master', 'ThisIsProtected'), 'utf8');
  return files;
}
