import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, statSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const installer = resolve('install-server.sh');
const IDENTITY = 'https://github.com/pelmenipower/Shellherd/.github/workflows/release.yml@refs/heads/main';
const DIGEST = `sha256:${'a'.repeat(64)}`;
const IMAGE_LINE = (version = '9.9.9') => `ghcr.io/pelmenipower/shellherd-server:v${version}@${DIGEST}\n`;
const sha = (data) => createHash('sha256').update(data).digest('hex');
const CADDY_RE = /^caddy:2\.\d+\.\d+-alpine@sha256:[a-f0-9]{64}$/;
/** Fixture for the one-time setup code the stubbed `init --setup` prints (8 x 4 lowercase hex). */
const FIXTURE_CODE = '0a1b-2c3d-4e5f-6071-8293-a4b5-c6d7-e8f9';
/** Fixture for the fingerprint the server container prints; not a real certificate. */
const FIXTURE_FP = Array.from({ length: 32 }, (_, i) => ((i * 7 + 1) % 256).toString(16).toUpperCase().padStart(2, '0')).join(':');

/**
 * Isolated sandbox: stubs for curl, cosign, docker and sleep on PATH, a fixture "release" directory served by
 * the curl stub and a private lock directory. Nothing here touches the network or a real Docker daemon.
 */
function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'shellherd-server-installer-test-'));
  const stubs = join(root, 'stubs');
  const release = join(root, 'release');
  const xdg = join(root, 'xdg');
  const logs = join(root, 'logs');
  const srv = join(root, 'srv');
  for (const dir of [stubs, release, xdg, logs]) mkdirSync(dir);
  const stub = (name, body) => writeFileSync(join(stubs, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  // curl: logs every URL; serves files from $RELEASE_DIR by basename, 22 when the file is missing.
  // The info probe answers with the origin found in the generated compose.yaml unless INFO_BODY is set.
  stub('curl', `url=''; out=''; all="$*"
while (($#)); do case "$1" in -o) out=$2; shift 2;; https://*|http://*) url=$1; shift;; *) shift;; esac; done
printf '%s\\n' "$url" >> "$LOGS/urls"
printf '%s\\n' "$all" >> "$LOGS/curlargs"
if [[ $url == https://api.github.com/*/releases/latest ]]; then printf '{"tag_name":"v%s"}' "$LATEST"; exit 0; fi
if [[ $url == http://127.0.0.1:*/v1/info || $url == https://*/v1/info ]]; then
  if [[ -n \${INFO_BODY+x} ]]; then printf '%s' "$INFO_BODY"; exit 0; fi
  o=$(sed -n 's/^ *SHELLHERD_SERVER_ORIGIN: "\\(.*\\)"$/\\1/p' "$SRV_DIR/compose.yaml")
  printf '{"rendezvous":true,"origin":"%s"}' "$o"; exit 0
fi
file="$RELEASE_DIR/\${url##*/}"
[[ -f $file ]] || exit 22
cp "$file" "$out"`);
  stub('cosign', `printf '%s\\n' "$*" >> "$LOGS/cosign"
case "$1" in verify) exit "\${COSIGN_IMAGE_EXIT:-0}";; esac
exit "\${COSIGN_EXIT:-0}"`);
  // docker: one log line per call; also drains stdin so a missing </dev/null would show up in $LOGS/stdin.
  stub('docker', `printf '%s\\n' "$*" >> "$LOGS/docker"
cat >> "$LOGS/stdin"
case "$*" in
  info) exit 0;;
  version\\ *) printf '%s\\n' "\${ENGINE-28.1.1}"; exit 0;;
  compose\\ version*) printf '%s\\n' "\${COMPOSE-2.29.0}"; exit 0;;
  image\\ inspect*) exit "\${IMAGE_EXISTS:-0}";;
  inspect\\ --format*) printf '%s\\n' "\${HEALTH-healthy}"; exit 0;;
  *' down '*) cp "$SRV_DIR/compose.yaml" "$LOGS/compose-at-down" 2>/dev/null; exit 0;;
  *' ps -q server'*) printf 'cid1\\n'; exit 0;;
  *' exec -T caddy cat '*) printf -- '-----BEGIN CERTIFICATE-----\\nFIXTURE\\n-----END CERTIFICATE-----\\n'; exit 0;;
  *' exec -T server node -e '*) printf '%s\\n' "\${FP-${FIXTURE_FP}}"; exit 0;;
  pull\\ *) exit "\${PULL_EXIT:-0}";;
  *'init --setup'*)
    if [[ -n \${SETUP_OUT+x} ]]; then printf '%s' "$SETUP_OUT"; else printf 'Creating shellherd-server-server-run\\r\\n%s\\r\\nDone\\n' "${FIXTURE_CODE}"; fi
    exit "\${INIT_EXIT:-0}";;
  *'up --no-start'*) exit "\${UP_NO_START_EXIT:-0}";;
  *' --entrypoint test '*) [[ \${CONFIGURED:-0} == 1 ]]; exit $?;;
esac
exit 0`);
  stub('sleep', 'exit 0');

  const env = (extra = {}) => ({
    ...process.env,
    PATH: `${stubs}:${process.env.PATH}`,
    HOME: root,
    XDG_RUNTIME_DIR: xdg,
    RELEASE_DIR: release,
    LOGS: logs,
    SRV_DIR: srv,
    LATEST: '9.9.9',
    ...extra,
  });
  /** Runs the installer with `--dir <sandbox>/srv` unless the arguments name a directory themselves. */
  const run = (args, extra = {}, options = {}) => {
    const full = args.includes('--dir') ? args : [...args, '--dir', srv];
    return spawnSync('bash', [installer, ...full], { env: env(extra), encoding: 'utf8', input: '', ...options });
  };
  const log = (name) => (existsSync(join(logs, name)) ? readFileSync(join(logs, name), 'utf8') : '');
  const publish = (assets, { bundle = true } = {}) => {
    for (const [name, data] of Object.entries(assets)) writeFileSync(join(release, name), data);
    const sums = Object.entries(assets).map(([name, data]) => `${sha(data)}  ${name}\n`).join('');
    writeFileSync(join(release, 'SHA256SUMS'), sums);
    if (bundle) writeFileSync(join(release, 'SHA256SUMS.sigstore.json'), '{}');
  };
  const read = (name) => readFileSync(join(srv, name), 'utf8');
  return {
    root, stubs, release, xdg, logs, srv, env, run, log, publish, read,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function withSandbox(fn) {
  const sb = sandbox();
  try { return fn(sb); } finally { sb.cleanup(); }
}

const withoutComments = (text) => text.split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');

/** The compose file V6 prescribes, written out independently of the installer. */
function expectedCompose({ mode, image, origin, port }) {
  const proxy = mode === 'proxy';
  return `# Generated by install-server.sh. Re-run the installer instead of editing this file.
services:
  server:
    image: ${image}
    restart: unless-stopped
    init: true
    user: "1000:1000"
    read_only: true
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
    pids_limit: 64
    mem_limit: 512m
    cpus: 1.0
    environment:
      # Public origin as clients reach it. Proofs are bound to it.
      SHELLHERD_SERVER_ORIGIN: "${origin}"
      # Minimum client version (x.y.z); the value comes from a .env file next to this file, which the installer never touches.
      SHELLHERD_SERVER_MIN_CLIENT: \${SHELLHERD_SERVER_MIN_CLIENT:-}
${proxy
    ? `      # Behind the host reverse proxy: the proxy reaches the container from the gateway of the fixed network below.
      SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.1"`
    : '      # No SHELLHERD_SERVER_TRUSTED_PROXY: without a proxy, X-Forwarded-For must never count.'}
    ports:
      - "127.0.0.1:${port}:8787"
    volumes:
      - server-data:/data
    tmpfs:
      - /tmp:rw,noexec,nosuid,size=16m,mode=1777
    stop_grace_period: 20s
    logging:
      driver: json-file
      options:
        max-size: "5m"
        max-file: "2"
${proxy
    ? `networks:
  default:
    ipam:
      config:
        - subnet: 172.31.87.0/24
          gateway: 172.31.87.1
`
    : ''}volumes:
  server-data:
`;
}

describe.runIf(process.platform === 'linux')('Linux Docker server installer', () => {
  it('has valid Bash syntax and explains its usage', () => {
    execFileSync('bash', ['-n', installer]);
    const help = spawnSync('bash', [installer, '--help'], { encoding: 'utf8' });
    expect(help.status).toBe(0);
    for (const word of ['--https', '--tls', '--email', '--origin', '--local', '--image']) expect(help.stdout).toContain(word);
    expect(help.stdout).not.toContain('--user');
    expect(help.stdout).toContain('Der Installer fragt nie nach einem Passwort. Beim ersten Lauf gibt er einen einmaligen Einrichtungscode aus.');
  });

  it('never uses sudo, source, eval or exported variables', () => {
    const code = readFileSync(installer, 'utf8').split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');
    for (const pattern of [/\bsource\b/, /\beval\b/, /\bexport\b/, /^\s*\.\s/m]) expect(code).not.toMatch(pattern);
    // The only sudo allowed is the firewall hint printed for the user; the installer never runs it.
    const executed = code.split('\n').filter((line) => !/^\s*(say |ufw=)/.test(line)).join('\n');
    expect(executed).not.toMatch(/\bsudo\b/);
    expect(code.match(/\bsudo\b/g).length).toBe(code.match(/sudo ufw allow/g).length);
  });

  it('refuses invalid arguments before the first docker call', () => {
    withSandbox(({ run, log, srv }) => {
      const bad = [
        ['--origin', 'http://a.example'], ['--origin', 'https://Host.example'], ['--origin', 'https://a.example/x'],
        ['--origin', 'https://a.example:443'], ['--origin', 'https://a.example:70000'], ['--origin'],
        ['--origin', 'https://a.example', '--local'], ['--local', '--user', 'a b'], ['--local', '--port', '70000'],
        ['--local', '--port', '80'], ['--local', '--dir', 'relativ'], ['--local', '--dir', '/tmp/../x'],
        ['--local', '--dir', '/tmp/x/..'], ['--local', '--dir', '/tmp/a b'], ['--local', '--dir', ''],
        ['--local', '--image', 'x', '--version', '1.2.3'], ['--local', '--version', '1.2'], ['--local', '--image', 'X Y'],
        ['--local', '--local'], ['--bogus'], [], ['--local', '--tls', 'internal'], ['--local', '--email', 'a@b.example'],
      ];
      for (const args of bad) {
        const result = run(args);
        expect(result.status, args.join(' ')).toBe(1);
        expect(log('docker'), args.join(' ')).toBe('');
      }
      expect(existsSync(srv)).toBe(false);
      expect(run(['--origin', 'https://a.example', '--local']).stderr).toContain('--origin und --local können nicht kombiniert werden.');
      expect(run([]).stderr).toContain('Beim ersten Lauf --https, --origin oder --local angeben.');
    });
  });

  it('rejects an existing Docker Engine older than 28 and a Compose v1', () => {
    withSandbox(({ run, log, srv }) => {
      const old = run(['--local', '--image', 'shellherd-server:local'], { ENGINE: '27.5.1' });
      expect(old.status).toBe(1);
      expect(old.stderr).toContain('ab Version 28');
      expect(log('docker')).not.toMatch(/ run | up /);
      expect(existsSync(srv)).toBe(false);
      const unknown = run(['--local', '--image', 'shellherd-server:local'], { ENGINE: '' });
      expect(unknown.status).toBe(1);
      expect(unknown.stderr).toContain('gefunden: unbekannt');
      expect(run(['--local', '--image', 'shellherd-server:local'], { COMPOSE: '1.29.2' }).status).toBe(1);
      const current = run(['--local', '--image', 'shellherd-server:local'], { COMPOSE: 'v5.0.0' });
      expect(current.status, current.stderr).toBe(0);
    });
  });

  describe('release download', () => {
    it('verifies the signed checksums and the image signature with the pinned identity and pulls by digest', () => {
      withSandbox(({ run, log, publish, srv }) => {
        publish({ 'server-image.txt': IMAGE_LINE() });
        const result = run(['--local']);
        expect(result.status, result.stderr).toBe(0);
        for (const url of log('urls').trim().split('\n')) {
          expect(url).toMatch(/^(https:\/\/github\.com\/pelmenipower\/Shellherd\/releases\/download\/v9\.9\.9\/[A-Za-z0-9._-]+|https:\/\/api\.github\.com\/repos\/pelmenipower\/Shellherd\/releases\/latest|http:\/\/127\.0\.0\.1:8787\/v1\/info)$/);
        }
        const cosign = log('cosign').trim().split('\n');
        expect(cosign).toHaveLength(2);
        expect(cosign[0]).toMatch(/^verify-blob --bundle \/\S+SHA256SUMS\.sigstore\.json /);
        expect(cosign[0]).toContain(`--certificate-identity ${IDENTITY}`);
        expect(cosign[1]).toBe(`verify --certificate-identity ${IDENTITY} --certificate-oidc-issuer https://token.actions.githubusercontent.com ghcr.io/pelmenipower/shellherd-server@${DIGEST}`);
        expect(log('docker')).toContain(`pull ghcr.io/pelmenipower/shellherd-server@${DIGEST}\n`);
        expect(log('docker')).not.toContain('compose.yaml pull');
        expect(result.stdout).toContain('Image-Signatur geprüft (Sigstore)');
      });
    });

    it('pulls before writing anything and aborts without a trace when the pull fails', () => {
      withSandbox(({ run, publish, srv }) => {
        publish({ 'server-image.txt': IMAGE_LINE() });
        const result = run(['--local'], { PULL_EXIT: '1' });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Das Image konnte nicht geladen werden: ghcr.io/pelmenipower/shellherd-server@');
        expect(existsSync(srv)).toBe(false);
      });
    });

    it('resolves the latest version through the API only when none is given', () => {
      withSandbox(({ run, log, publish }) => {
        publish({ 'server-image.txt': IMAGE_LINE() });
        expect(run(['--local', '--version', 'v9.9.9']).status).toBe(0);
        expect(log('urls')).not.toContain('api.github.com');
      });
      withSandbox(({ run, log, publish }) => {
        publish({ 'server-image.txt': IMAGE_LINE() });
        expect(run(['--local']).status).toBe(0);
        expect(log('urls')).toContain('https://api.github.com/repos/pelmenipower/Shellherd/releases/latest');
      });
    });

    it('aborts before writing when the checksum of server-image.txt is wrong', () => {
      withSandbox(({ run, log, publish, release, srv }) => {
        publish({ 'server-image.txt': IMAGE_LINE() });
        writeFileSync(join(release, 'server-image.txt'), IMAGE_LINE().replace('aaaa', 'bbbb'));
        const result = run(['--local']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Prüfsumme von server-image.txt stimmt nicht überein.');
        expect(log('docker')).not.toMatch(/^pull /m);
        expect(existsSync(srv)).toBe(false);
      });
    });

    it('rejects a server-image.txt of another version, with extra lines or in a wrong format', () => {
      for (const content of [IMAGE_LINE('9.9.8'), `${IMAGE_LINE()}${IMAGE_LINE()}`, `ghcr.io/evil/x:v9.9.9@${DIGEST}\n`, `ghcr.io/pelmenipower/shellherd-server:v9.9.9@sha256:${'A'.repeat(64)}\n`]) {
        withSandbox(({ run, log, publish, srv }) => {
          publish({ 'server-image.txt': content });
          const result = run(['--local']);
          expect(result.status, content).toBe(1);
          expect(result.stderr).toContain('server-image.txt ist ungültig.');
          expect(log('docker')).not.toMatch(/^pull /m);
          expect(existsSync(srv)).toBe(false);
        });
      }
    });

    it('explains that older releases carry no server image', () => {
      withSandbox(({ run, publish, srv }) => {
        publish({ 'other.txt': 'x' });
        const result = run(['--local']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('0.34.0');
        expect(existsSync(srv)).toBe(false);
      });
    });

    it('aborts on an invalid signature of SHA256SUMS or of the image', () => {
      withSandbox(({ run, log, publish, srv }) => {
        publish({ 'server-image.txt': IMAGE_LINE() });
        const sums = run(['--local'], { COSIGN_EXIT: '1' });
        expect(sums.status).toBe(1);
        expect(log('docker')).not.toMatch(/^pull /m);
        const image = run(['--local'], { COSIGN_IMAGE_EXIT: '1' });
        expect(image.status).toBe(1);
        expect(image.stderr).toContain('Die Signatur des Server-Images ist ungültig oder nicht abrufbar. Nichts wurde geändert.');
        expect(log('docker')).not.toMatch(/^pull /m);
        expect(existsSync(srv)).toBe(false);
      });
    });

    it('falls back to the checksum with a hint when the release has no signature bundle', () => {
      withSandbox(({ run, publish }) => {
        publish({ 'server-image.txt': IMAGE_LINE() }, { bundle: false });
        const result = run(['--local']);
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).toContain('keine Sigstore-Signatur');
      });
    });
  });

  it('uses a local image without any download', () => {
    withSandbox(({ run, log }) => {
      const result = run(['--local', '--image', 'shellherd-server:local']);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('Lokales Image ohne Prüfung: shellherd-server:local');
      expect(log('urls').trim()).toBe('http://127.0.0.1:8787/v1/info');
      expect(log('cosign')).toBe('');
      expect(log('docker')).not.toMatch(/^pull /m);
      expect(log('docker')).toContain('image inspect shellherd-server:local');
    });
    withSandbox(({ run, srv }) => {
      const missing = run(['--local', '--image', 'shellherd-server:local'], { IMAGE_EXISTS: '1' });
      expect(missing.status).toBe(1);
      expect(missing.stderr).toContain('Lokales Image nicht gefunden: shellherd-server:local');
      expect(existsSync(srv)).toBe(false);
    });
  });

  describe('generated files', () => {
    const IMAGE = 'shellherd-server:local';

    it('writes the exact local compose file and the state file, and no .env', () => {
      withSandbox(({ run, read, srv }) => {
        const result = run(['--local', '--image', IMAGE]);
        expect(result.status, result.stderr).toBe(0);
        const compose = read('compose.yaml');
        expect(compose).toBe(expectedCompose({ mode: 'local', image: IMAGE, origin: 'http://127.0.0.1:8787', port: 8787 }));
        for (const needle of ['read_only: true', 'cap_drop: [ALL]', 'no-new-privileges:true', 'restart: unless-stopped', '- "127.0.0.1:8787:8787"']) {
          expect(compose).toContain(needle);
        }
        expect(compose).not.toMatch(/^\s*SHELLHERD_SERVER_TRUSTED_PROXY:/m);
        for (const needle of ['ipam', 'networks:', 'build:']) expect(compose).not.toContain(needle);
        // The only interpolation is the optional minimum client version with an empty default; nothing else needs a .env.
        expect(compose.replaceAll('${SHELLHERD_SERVER_MIN_CLIENT:-}', '')).not.toContain('${');
        expect(read('shellherd-server.conf')).toBe(
          '# Written by install-server.sh. Not read by Docker Compose.\nMODE=local\nORIGIN=http://127.0.0.1:8787\nPORT=8787\nIMAGE=shellherd-server:local\nVERSION=local\n',
        );
        expect(readdirSync(srv).sort()).toEqual(['compose.yaml', 'shellherd-server.conf']);
        expect(statSync(join(srv, 'compose.yaml')).mode & 0o777).toBe(0o644);
        expect(statSync(join(srv, 'shellherd-server.conf')).mode & 0o777).toBe(0o644);
        expect(statSync(srv).mode & 0o777).toBe(0o755);
      });
    });

    it('writes the exact proxy compose file with a custom port', () => {
      withSandbox(({ run, read }) => {
        const result = run(['--origin', 'https://sync.example.home:8443/', '--port', '9000', '--image', IMAGE]);
        expect(result.status, result.stderr).toBe(0);
        const compose = read('compose.yaml');
        expect(compose).toBe(expectedCompose({ mode: 'proxy', image: IMAGE, origin: 'https://sync.example.home:8443', port: 9000 }));
        expect(compose).toContain('SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.1"');
        expect(compose).toContain('gateway: 172.31.87.1');
        expect(read('shellherd-server.conf')).toContain('MODE=proxy\nORIGIN=https://sync.example.home:8443\nPORT=9000\nIMAGE=shellherd-server:local\n');
        expect(read('shellherd-server.conf')).not.toContain('ACCOUNT');
      });
    });

    it('stays aligned with server/compose.yaml', () => {
      withSandbox(({ run, read }) => {
        const norm = (text) => withoutComments(text.replace(/\r/g, ''));
        const checkout = norm(readFileSync(resolve('server/compose.yaml'), 'utf8'))
          .split('\n')
          .filter((line) => !['    build:', '      context: ..', '      dockerfile: server/Dockerfile'].includes(line))
          .map((line) => {
            if (line.startsWith('    image:')) return `    image: ${IMAGE}`;
            if (line.startsWith('      SHELLHERD_SERVER_ORIGIN:')) return '      SHELLHERD_SERVER_ORIGIN: "ORIGIN"';
            return line;
          })
          .join('\n');
        const pin = (text) => text.replace(/SHELLHERD_SERVER_ORIGIN: ".*"/, 'SHELLHERD_SERVER_ORIGIN: "ORIGIN"');
        expect(run(['--origin', 'https://sync.example.home', '--image', IMAGE]).status).toBe(0);
        const proxy = pin(norm(read('compose.yaml')));
        expect(proxy).toBe(checkout);
        expect(run(['--local', '--image', IMAGE]).status).toBe(0);
        const local = pin(norm(read('compose.yaml')));
        const derived = proxy.split('\n').filter((line) => !line.includes('SHELLHERD_SERVER_TRUSTED_PROXY:'));
        const networks = derived.indexOf('networks:');
        expect(local).toBe([...derived.slice(0, networks), ...derived.slice(networks + 6)].join('\n'));
      });
    });
  });

  describe('setup code', () => {
    const IMG = 'shellherd-server:local';
    const CODE_LINE = `Einrichtungscode (24 Stunden gültig, genau einmal): ${FIXTURE_CODE}`;

    it('runs init --setup, takes the code from noisy output and prints it, in local, proxy and https mode', () => {
      for (const args of [['--local'], ['--origin', 'https://sync.example.home'], ['--https', 'sync.example.org']]) {
        withSandbox(({ run, log, srv }) => {
          const result = run([...args, '--image', IMG]);
          expect(result.status, result.stderr).toBe(0);
          const docker = log('docker');
          expect(docker).toContain(`compose -f ${srv}/compose.yaml run --rm -T server init --setup\n`);
          expect(docker).toContain(`compose -f ${srv}/compose.yaml run --rm -T --entrypoint test server -f /data/server.json\n`);
          expect(docker).not.toContain('init --generated');
          expect(result.stdout.split('\n')).toContain(CODE_LINE);
          expect(result.stdout.match(new RegExp(FIXTURE_CODE, 'g'))).toHaveLength(1);
          // The code reaches no argv, no state file and no log of Docker calls.
          expect(docker).not.toContain(FIXTURE_CODE);
          for (const name of readdirSync(srv)) expect(readFileSync(join(srv, name), 'utf8')).not.toContain(FIXTURE_CODE);
        });
      }
    });

    it('prints neither a password file command nor lock-enrollment, and never reads a password', () => {
      withSandbox(({ run, log }) => {
        const result = run(['--local', '--image', IMG]);
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).not.toContain('initial-password');
        expect(result.stdout).not.toContain('lock-enrollment');
        expect(result.stdout).not.toContain('Serverpasswort');
        expect(log('docker')).not.toContain('initial-password');
        expect(log('docker')).not.toContain('--entrypoint cat');
      });
    });

    it('takes the last code line when the output has several', () => {
      withSandbox(({ run }) => {
        const result = run(['--local', '--image', IMG], { SETUP_OUT: `1111-2222-3333-4444-5555-6666-7777-8888\n${FIXTURE_CODE}\n` });
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).toContain(CODE_LINE);
      });
    });

    it('warns about --user and ignores it', () => {
      withSandbox(({ run, log, read }) => {
        const result = run(['--local', '--user', 'alice', '--image', IMG]);
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).toContain('--user wird nicht mehr gebraucht und ignoriert: Zugänge legst du in Shellherd an (Einrichtungscode).');
        expect(log('docker')).not.toContain('alice');
        expect(read('shellherd-server.conf')).not.toContain('alice');
        expect(run(['--local', '--user', 'a b']).status).toBe(1);
      });
    });

    it('skips init on a configured server and names the setup-code command instead', () => {
      withSandbox(({ run, log, srv }) => {
        expect(run(['--local', '--image', IMG]).status).toBe(0);
        const before = log('docker').split('init --setup').length;
        const second = run(['--image', IMG], { CONFIGURED: '1' });
        expect(second.status, second.stderr).toBe(0);
        expect(log('docker').split('init --setup')).toHaveLength(before);
        expect(second.stdout).toContain('Konfiguration vorhanden, init übersprungen.');
        expect(second.stdout).not.toContain('Einrichtungscode (24 Stunden');
        expect(second.stdout).not.toContain('Das bestehende Konto');
        const c = `docker compose -f ${srv}/compose.yaml`;
        const lines = second.stdout.split('\n');
        for (const line of [
          'Zugänge verwaltest du in Shellherd: Einstellungen → Team.',
          'Neuer Einrichtungscode (z. B. für den ersten Admin-Zugang):',
          `  ${c} stop server && ${c} run --rm -T server setup-code && ${c} up -d`,
        ]) expect(lines, line).toContain(line);
        expect(second.stdout).not.toContain('Nächste Schritte');
        expect(second.stdout).not.toContain('lock-enrollment');
      });
    });

    it('accepts a state file without ACCOUNT and writes none', () => {
      withSandbox(({ run, srv, read }) => {
        expect(run(['--local', '--image', IMG]).status).toBe(0);
        const text = read('shellherd-server.conf');
        expect(text).not.toContain('ACCOUNT');
        writeFileSync(join(srv, 'shellherd-server.conf'), text);
        const second = run(['--image', IMG], { CONFIGURED: '1' });
        expect(second.status, second.stderr).toBe(0);
        expect(second.stdout).not.toContain('Das bestehende Konto');
      });
    });

    it('accepts an old state file with ACCOUNT, names the migration and drops the key', () => {
      withSandbox(({ run, srv, read }) => {
        expect(run(['--local', '--image', IMG]).status).toBe(0);
        writeFileSync(join(srv, 'shellherd-server.conf'), `# old\nMODE=local\nORIGIN=http://127.0.0.1:8787\nPORT=8787\nACCOUNT=alice\nIMAGE=${IMG}\nVERSION=local\n`);
        const second = run(['--image', IMG], { CONFIGURED: '1' });
        expect(second.status, second.stderr).toBe(0);
        expect(second.stdout).toContain('Das bestehende Konto „alice“ wird beim Start zum Admin; Daten und Geräte bleiben erhalten.');
        expect(read('shellherd-server.conf')).not.toContain('ACCOUNT');
        writeFileSync(join(srv, 'shellherd-server.conf'), `MODE=local\nORIGIN=http://127.0.0.1:8787\nPORT=8787\nACCOUNT=a b\nIMAGE=${IMG}\nVERSION=local\n`);
        const bad = run(['--image', IMG], { CONFIGURED: '1' });
        expect(bad.status).toBe(1);
        expect(bad.stderr).toContain('shellherd-server.conf ist beschädigt');
      });
    });

    it('reports a network problem from up --no-start and never runs init', () => {
      withSandbox(({ run, log }) => {
        const result = run(['--origin', 'https://sync.example.home', '--image', IMG], { UP_NO_START_EXIT: '1' });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('172.31.87.0/24');
        expect(log('docker')).not.toContain('init --setup');
        expect(log('docker')).not.toContain('--entrypoint test');
      });
    });

    it('fails clearly when init fails', () => {
      withSandbox(({ run }) => {
        const result = run(['--local', '--image', IMG], { INIT_EXIT: '1' });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Die Einrichtung des Servers ist fehlgeschlagen.');
      });
    });

    it('aborts when the output holds no code line, also for near misses', () => {
      for (const out of ['Done\n', '', '0A1B-2C3D-4E5F-6071-8293-A4B5-C6D7-E8F9\n', '0a1b-2c3d-4e5f-6071-8293-a4b5-c6d7\n', ` ${FIXTURE_CODE}x\n`]) {
        withSandbox(({ run }) => {
          const result = run(['--local', '--image', IMG], { SETUP_OUT: out });
          expect(result.status, out).toBe(1);
          expect(result.stderr).toContain('Die Einrichtung des Servers ist fehlgeschlagen.');
          expect(result.stdout).not.toContain('Einrichtungscode (24');
          expect(result.stdout).not.toContain('Nächste Schritte');
        });
      }
    });
  });

  describe('repeated runs', () => {
    it('takes mode, origin and port from the state file without arguments', () => {
      withSandbox(({ run, read }) => {
        expect(run(['--origin', 'https://sync.example.home', '--port', '9100', '--image', 'shellherd-server:local']).status).toBe(0);
        const second = run(['--image', 'shellherd-server:local'], { CONFIGURED: '1' });
        expect(second.status, second.stderr).toBe(0);
        expect(second.stdout).not.toContain('Die Origin ändert sich');
        expect(read('compose.yaml')).toContain('SHELLHERD_SERVER_ORIGIN: "https://sync.example.home"');
        expect(read('compose.yaml')).toContain('- "127.0.0.1:9100:8787"');
      });
    });

    it('rewrites the files and warns when the origin changes', () => {
      withSandbox(({ run, read }) => {
        expect(run(['--local', '--image', 'shellherd-server:local']).status).toBe(0);
        const changed = run(['--origin', 'https://neu.example', '--image', 'shellherd-server:local'], { CONFIGURED: '1' });
        expect(changed.status, changed.stderr).toBe(0);
        expect(changed.stdout).toContain('Die Origin ändert sich. Eingeschriebene Geräte sind an die alte Origin gebunden und müssen neu angemeldet werden.');
        expect(changed.stdout).toContain('Neu anmelden: Jeder Zugang meldet seine Geräte mit Benutzername und Passwort neu an (bei gesperrter Einschreibung vorher unlock-enrollment, danach wieder lock-enrollment). Vergessene Passwörter setzt rotate-password <benutzer> bei gestopptem Server neu (siehe server/README.md, „Einschreibung sperren“).');
        expect(read('compose.yaml')).toContain('SHELLHERD_SERVER_ORIGIN: "https://neu.example"');
        expect(read('shellherd-server.conf')).toContain('MODE=proxy\nORIGIN=https://neu.example\n');
      });
    });

    it('refuses a foreign compose.yaml and a corrupt state file', () => {
      withSandbox(({ run, srv, log }) => {
        mkdirSync(srv);
        writeFileSync(join(srv, 'compose.yaml'), 'services: {}\n');
        const foreign = run(['--local', '--image', 'shellherd-server:local']);
        expect(foreign.status).toBe(1);
        expect(foreign.stderr).toContain('enthält eine fremde compose.yaml');
        expect(readFileSync(join(srv, 'compose.yaml'), 'utf8')).toBe('services: {}\n');
        for (const bad of ['MODE=local\n', 'MODE=proxy\nORIGIN=http://a.example\nPORT=8787\nACCOUNT=a\nIMAGE=x\nVERSION=local\n', '$(touch /tmp/pwned)\n', 'MODE=local\nMODE=local\n']) {
          writeFileSync(join(srv, 'shellherd-server.conf'), bad);
          const result = run(['--local', '--image', 'shellherd-server:local']);
          expect(result.status, bad).toBe(1);
          expect(result.stderr).toContain('shellherd-server.conf ist beschädigt');
        }
        expect(log('docker')).toBe('');
      });
    });

    it('does not announce an origin change when the run fails before writing', () => {
      withSandbox(({ run }) => {
        expect(run(['--local', '--image', 'shellherd-server:local']).status).toBe(0);
        const failed = run(['--origin', 'https://neu.example', '--image', 'shellherd-server:local'], { ENGINE: '27.5.1' });
        expect(failed.status).toBe(1);
        expect(failed.stdout).not.toContain('Die Origin ändert sich');
      });
    });

    it('refuses to run twice at the same time', () => {
      withSandbox(({ run, xdg, root }) => {
        const lock = join(xdg, `shellherd-server-install-${process.getuid()}.lock`);
        // The holder is reparented to init so the test process never has to reap it.
        execFileSync('bash', ['-c', `flock -n "${lock}" sleep 3 >/dev/null 2>&1 & sleep 0.4`], { cwd: root });
        const result = run(['--local', '--image', 'shellherd-server:local']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Ein anderer Shellherd-Server-Installer läuft bereits.');
      });
    });
  });

  it('keeps its own script out of every child process under curl | bash', () => {
    withSandbox(({ env, log, srv }) => {
      const input = `${readFileSync(installer, 'utf8')}\n# STDIN-MARKER\n`;
      const result = spawnSync('bash', ['-s', '--', '--local', '--image', 'x', '--dir', srv], { env: env(), input, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      expect(log('docker')).not.toBe('');
      expect(log('stdin')).not.toContain('STDIN-MARKER');
    });
  });

  describe('output', () => {
    it('prints the proxy block with the setup code and next steps', () => {
      withSandbox(({ run, srv }) => {
        const result = run(['--origin', 'https://sync.example.home', '--image', 'shellherd-server:local']);
        expect(result.status, result.stderr).toBe(0);
        const c = `docker compose -f ${srv}/compose.yaml`;
        const lines = result.stdout.split('\n');
        for (const line of [
          `Shellherd-Server läuft: https://sync.example.home (Ordner ${srv}, Port 127.0.0.1:8787)`,
          `Einrichtungscode (24 Stunden gültig, genau einmal): ${FIXTURE_CODE}`,
          'Nächste Schritte:',
          '  1. 127.0.0.1:8787 unter https://sync.example.home per HTTPS erreichbar machen, z. B. mit tailscale serve --bg 8787 oder Caddy (siehe server/README.md).',
          'Vault-Sync: Beta · ohne unabhängigen Sicherheitsreview.',
          '  2. In Shellherd: Einstellungen → Allgemein → „Vault-Sync mit eigenem Server (Beta)“ einschalten.',
          '  3. Vault entsperren, Einstellungen → Vault → „Mit Server synchronisieren …“, Server-URL https://sync.example.home/ eingeben, „Neuen Zugang anlegen“ wählen und den Einrichtungscode eingeben. Dieser erste Zugang ist Admin. Den Wiederherstellungscode notieren.',
          '  4. Kollegen einladen: Einstellungen → Team → „Einladungslink erzeugen“. Jede Person legt damit ihren eigenen Zugang an.',
          'Neuer Einrichtungscode, falls abgelaufen:',
          `  ${c} stop server && ${c} run --rm -T server setup-code && ${c} up -d`,
          `Update: den Installationsbefehl erneut ausführen. Logs: ${c} logs server`,
        ]) expect(lines, line).toContain(line);
      });
    });

    it('prints the local block', () => {
      withSandbox(({ run, srv }) => {
        const result = run(['--local', '--port', '9200', '--image', 'shellherd-server:local']);
        expect(result.status, result.stderr).toBe(0);
        const c = `docker compose -f ${srv}/compose.yaml`;
        const lines = result.stdout.split('\n');
        for (const line of [
          `Shellherd-Server läuft: http://127.0.0.1:9200 (Ordner ${srv}, nur auf diesem Rechner)`,
          `Einrichtungscode (24 Stunden gültig, genau einmal): ${FIXTURE_CODE}`,
          'Vault-Sync: Beta · ohne unabhängigen Sicherheitsreview.',
          '  1. In Shellherd: Einstellungen → Allgemein → „Vault-Sync mit eigenem Server (Beta)“ einschalten.',
          '  2. Vault entsperren, Einstellungen → Vault → „Mit Server synchronisieren …“, Server-URL http://127.0.0.1:9200/ eingeben (nicht localhost), „Neuen Zugang anlegen“ wählen und den Einrichtungscode eingeben. Dieser erste Zugang ist Admin. Den Wiederherstellungscode notieren.',
          '  3. Kollegen einladen: Einstellungen → Team → „Einladungslink erzeugen“. Jede Person legt damit ihren eigenen Zugang an.',
          'Neuer Einrichtungscode, falls abgelaufen:',
          `  ${c} stop server && ${c} run --rm -T server setup-code && ${c} up -d`,
        ]) expect(lines, line).toContain(line);
      });
    });

    it('fails and shows the logs when the server does not answer with the expected origin', () => {
      withSandbox(({ run, log }) => {
        const result = run(['--local', '--image', 'shellherd-server:local'], { INFO_BODY: '{"rendezvous":true,"origin":"http://other.example"}' });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Der Server antwortet nicht auf http://127.0.0.1:8787/v1/info.');
        expect(log('docker')).toContain('logs --tail 40 server\n');
      });
    });
  });

  describe('HTTPS mode with Caddy', { timeout: 60_000 }, () => {
    const IMAGE = 'shellherd-server:local';
    const https = (host, extra = []) => ['--https', host, '--image', IMAGE, ...extra];

    it('pins the Caddy image by its multi-arch index digest, never by a bare tag', () => {
      const code = readFileSync(installer, 'utf8');
      const match = code.match(/^CADDY_IMAGE='([^']+)'$/m);
      expect(match?.[1]).toMatch(CADDY_RE);
      const [, minor] = match[1].match(/^caddy:2\.(\d+)\./);
      expect(Number(minor)).toBeGreaterThanOrEqual(8);
    });

    it('refuses invalid hosts and combinations before the first docker call', () => {
      withSandbox(({ run, log, srv }) => {
        const bad = [
          ['--https', 'Sync.Example.org'], ['--https', 'host:8443'], ['--https', '10.0.0.1/x'], ['--https', 'a.example/'],
          ['--https', 'localhost'], ['--https', 'a.localhost'], ['--https', '127.0.0.1'], ['--https', '127.9.9.9'], ['--https', '0.0.0.0'],
          ['--https', '1.2.3'], ['--https', '01.2.3.4'], ['--https', '256.1.1.1'], ['--https', '1.2.3.4.5'], ['--https', '-a.example'],
          ['--https', `${'a'.repeat(64)}.example`], ['--https', `${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.${'e'.repeat(20)}`],
          ['--https'], ['--https', ''], ['--https', 'a.example', '--https', 'b.example'],
          ['--https', 'a.example', '--origin', 'https://b.example'], ['--https', 'a.example', '--local'], ['--https', 'a.example', '--port', '9000'],
          ['--https', '10.0.0.1', '--tls', 'acme'], ['--https', 'a.example', '--tls', 'bogus'],
          ['--https', 'a.example', '--tls', 'internal', '--email', 'a@b.example'], ['--https', 'box.local', '--email', 'a@b.example'],
          ['--https', 'a.example', '--email', 'not-an-email'], ['--https', 'a.example', '--email', 'a b@x.example'],
        ];
        for (const args of bad) {
          const result = run([...args, '--image', IMAGE]);
          expect(result.status, args.join(' ')).toBe(1);
          expect(log('docker'), args.join(' ')).toBe('');
        }
        expect(existsSync(srv)).toBe(false);
        const text = (args) => run([...args, '--image', IMAGE]).stderr;
        expect(text(['--https', 'Host.example'])).toContain('--https braucht einen Hostnamen in Kleinbuchstaben oder eine IPv4-Adresse, ohne Port und ohne Pfad.');
        expect(text(['--https', 'a.example', '--port', '9000'])).toContain('--https kann nicht mit --origin, --local oder --port kombiniert werden.');
        expect(text(['--local', '--tls', 'internal'])).toContain('--tls und --email gibt es nur zusammen mit --https.');
        expect(text(['--https', '10.0.0.1', '--tls', 'acme'])).toContain("Let's Encrypt braucht einen DNS-Namen; für eine IP-Adresse --tls internal verwenden.");
        expect(text(['--https', 'box.local', '--email', 'a@b.example'])).toContain("--email gibt es nur mit Let's Encrypt (--tls acme).");
        expect(text(['--https', 'a.example', '--email', 'x'])).toContain('Ungültige E-Mail-Adresse.');
      });
    });

    it('accepts valid hosts', () => {
      for (const host of ['sync.example.org', '192.168.1.20', 'syncbox', 'xn--bcher-kva.example', '10.0.0.1']) {
        withSandbox(({ run }) => {
          const result = run(https(host));
          expect(result.status, `${host}: ${result.stderr}`).toBe(0);
        });
      }
    });

    it('chooses the certificate mode automatically and lets --tls override it', () => {
      const cases = [
        ['192.168.1.20', [], 'internal'], ['syncbox', [], 'internal'], ['box.local', [], 'internal'], ['a.lan', [], 'internal'],
        ['a.internal', [], 'internal'], ['syncbox.home.arpa', [], 'internal'], ['sync.example.org', [], 'acme'],
        ['sync.example.org', ['--tls', 'internal'], 'internal'], ['box.local', ['--tls', 'acme'], 'acme'],
      ];
      for (const [host, extra, tls] of cases) {
        withSandbox(({ run, read }) => {
          const result = run(https(host, extra));
          expect(result.status, `${host}: ${result.stderr}`).toBe(0);
          expect(read('shellherd-server.conf'), host).toContain(`MODE=https\nORIGIN=https://${host}\nPORT=8787\n`);
          expect(read('shellherd-server.conf'), host).toContain(`TLS=${tls}\n`);
          expect(read('Caddyfile').includes('issuer internal'), host).toBe(tls === 'internal');
        });
      }
    });

    /** The compose file §4.9 prescribes, written out independently of the installer. */
    function expectedHttpsCompose({ host, tls, caddy }) {
      return `# Generated by install-server.sh. Re-run the installer instead of editing this file.
services:
  server:
    image: ${IMAGE}
    restart: unless-stopped
    init: true
    user: "1000:1000"
    read_only: true
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
    pids_limit: 64
    mem_limit: 512m
    cpus: 1.0
    environment:
      # Public origin as clients reach it. Proofs are bound to it.
      SHELLHERD_SERVER_ORIGIN: "https://${host}"
      # Minimum client version (x.y.z); the value comes from a .env file next to this file, which the installer never touches.
      SHELLHERD_SERVER_MIN_CLIENT: \${SHELLHERD_SERVER_MIN_CLIENT:-}
      # Only the Caddy container (fixed address below) may set X-Forwarded-For.
      SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.2"
    # No published port: Caddy reaches server:8787 inside the project network.
    volumes:
      - server-data:/data
    tmpfs:
      - /tmp:rw,noexec,nosuid,size=16m,mode=1777
    stop_grace_period: 20s
    logging:
      driver: json-file
      options:
        max-size: "5m"
        max-file: "2"
    networks:
      default:
        ipv4_address: 172.31.87.3
  caddy:
    image: ${caddy}
    restart: unless-stopped
    read_only: true
    cap_drop: [ALL]
    cap_add: [NET_BIND_SERVICE]
    security_opt:
      - no-new-privileges:true
    pids_limit: 128
    mem_limit: 256m
    cpus: 1.0
    ports:
${tls === 'acme' ? '      - "80:80"\n' : ''}      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
    tmpfs:
      - /tmp:rw,noexec,nosuid,size=16m,mode=1777
    stop_grace_period: 10s
    logging:
      driver: json-file
      options:
        max-size: "5m"
        max-file: "2"
    networks:
      default:
        ipv4_address: 172.31.87.2
networks:
  default:
    ipam:
      config:
        - subnet: 172.31.87.0/24
          gateway: 172.31.87.1
volumes:
  server-data:
  caddy-data:
  caddy-config:
`;
    }

    function expectedCaddyfile({ host, tls, email }) {
      const lines = ['# Generated by install-server.sh. Re-run the installer instead of editing this file.', '{', '\tadmin off', '\tskip_install_trust'];
      if (tls === 'acme' && email) lines.push(`\temail ${email}`);
      // Clients send no SNI for an IP address; without default_sni Caddy finds no certificate.
      if (tls === 'internal') lines.push(`\tdefault_sni ${host}`);
      lines.push(
        '\tservers {', '\t\tprotocols h1 h2', '\t\ttimeouts {', '\t\t\tread_header 5s', '\t\t\tread_body 10s', '\t\t\twrite 30s', '\t\t\tidle 60s', '\t\t}', '\t}',
        '}', '', `${host} {`,
      );
      if (tls === 'internal') lines.push('\ttls {', '\t\tissuer internal {', '\t\t\tlifetime 26280h', '\t\t\tsign_with_root', '\t\t}', '\t}');
      lines.push(
        '\trequest_body {', '\t\tmax_size 1MiB', '\t}', '\t@api path /v1/*', '\thandle @api {', '\t\treverse_proxy server:8787 {', '\t\t\ttransport http {',
        '\t\t\t\tdial_timeout 2s', '\t\t\t\tresponse_header_timeout 20s', '\t\t\t}', '\t\t}', '\t}', '\thandle {', '\t\trespond 404', '\t}', '\theader -Server', '}', '',
      );
      return lines.join('\n');
    }

    const caddyOf = (code) => code.match(/^CADDY_IMAGE='([^']+)'$/m)[1];

    it('writes the exact compose file and Caddyfile for Let\'s Encrypt', () => {
      withSandbox(({ run, read, srv }) => {
        const result = run(https('sync.example.org', ['--email', 'admin@example.org']));
        expect(result.status, result.stderr).toBe(0);
        const caddy = caddyOf(readFileSync(installer, 'utf8'));
        expect(read('compose.yaml')).toBe(expectedHttpsCompose({ host: 'sync.example.org', tls: 'acme', caddy }));
        expect(read('Caddyfile')).toBe(expectedCaddyfile({ host: 'sync.example.org', tls: 'acme', email: 'admin@example.org' }));
        expect(read('shellherd-server.conf')).toBe(
          `# Written by install-server.sh. Not read by Docker Compose.\nMODE=https\nORIGIN=https://sync.example.org\nPORT=8787\nIMAGE=${IMAGE}\nVERSION=local\nTLS=acme\nEMAIL=admin@example.org\n`,
        );
        expect(readdirSync(srv).sort()).toEqual(['Caddyfile', 'compose.yaml', 'shellherd-server.conf']);
        for (const name of ['compose.yaml', 'Caddyfile', 'shellherd-server.conf']) expect(statSync(join(srv, name)).mode & 0o777).toBe(0o644);
      });
    });

    it('writes the exact compose file and Caddyfile for the internal certificate', () => {
      withSandbox(({ run, read }) => {
        const result = run(https('192.168.1.20'));
        expect(result.status, result.stderr).toBe(0);
        const caddy = caddyOf(readFileSync(installer, 'utf8'));
        expect(read('compose.yaml')).toBe(expectedHttpsCompose({ host: '192.168.1.20', tls: 'internal', caddy }));
        expect(read('Caddyfile')).toBe(expectedCaddyfile({ host: '192.168.1.20', tls: 'internal' }));
        expect(read('shellherd-server.conf')).toContain('TLS=internal\n');
        expect(read('shellherd-server.conf')).not.toContain('EMAIL');
      });
    });

    it('keeps the security properties of the HTTPS compose file', () => {
      withSandbox(({ run, read }) => {
        expect(run(https('sync.example.org')).status).toBe(0);
        const compose = read('compose.yaml');
        const server = compose.slice(compose.indexOf('  server:'), compose.indexOf('  caddy:'));
        const caddy = compose.slice(compose.indexOf('  caddy:'), compose.indexOf('\nnetworks:'));
        expect(server).not.toMatch(/^\s*ports:/m);
        expect(server).not.toContain('cap_add');
        expect(server).toContain('ipv4_address: 172.31.87.3');
        expect(caddy).toContain('ipv4_address: 172.31.87.2');
        expect(caddy.match(/cap_add: \[NET_BIND_SERVICE\]/g)).toHaveLength(1);
        expect(compose.match(/cap_add/g)).toHaveLength(1);
        expect(compose).toContain('SHELLHERD_SERVER_TRUSTED_PROXY: "172.31.87.2"');
        expect(compose).not.toContain('172.31.87.1"\n');
        expect(compose).not.toContain('443:443/udp');
        expect(compose).not.toContain('ip_range');
        expect(caddy).toContain('- "80:80"');
        expect(caddy).toContain('read_only: true');
      });
      withSandbox(({ run, read }) => {
        expect(run(https('192.168.1.20')).status).toBe(0);
        expect(read('compose.yaml')).not.toContain('80:80');
      });
    });

    it('keeps the Caddyfile strict: no encoding, no access log, no admin API, HTTP/1.1 and HTTP/2 only', () => {
      withSandbox(({ run, read }) => {
        expect(run(https('sync.example.org', ['--email', 'admin@example.org'])).status).toBe(0);
        const text = read('Caddyfile');
        for (const needle of ['admin off', 'skip_install_trust', 'protocols h1 h2', 'reverse_proxy server:8787', 'respond 404', 'header -Server', 'email admin@example.org']) {
          expect(text).toContain(needle);
        }
        for (const needle of ['encode', 'log ', 'tls {', 'sign_with_root', 'h3']) expect(text).not.toContain(needle);
      });
      withSandbox(({ run, read }) => {
        expect(run(https('sync.example.org')).status).toBe(0);
        expect(read('Caddyfile')).not.toMatch(/^\s*email /m);
      });
      withSandbox(({ run, read }) => {
        expect(run(https('192.168.1.20')).status).toBe(0);
        expect(read('Caddyfile')).toContain('\ttls {\n\t\tissuer internal {\n\t\t\tlifetime 26280h\n\t\t\tsign_with_root\n\t\t}\n\t}\n');
      });
    });

    it('pulls the Caddy image before writing anything and aborts without a trace when that fails', () => {
      withSandbox(({ run, log, srv }) => {
        const caddy = caddyOf(readFileSync(installer, 'utf8'));
        const ok = run(https('sync.example.org'));
        expect(ok.status, ok.stderr).toBe(0);
        expect(log('docker')).toContain(`pull ${caddy}\n`);
        expect(log('docker').indexOf(`pull ${caddy}`)).toBeLessThan(log('docker').indexOf('up --no-start'));
      });
      withSandbox(({ run, srv }) => {
        const failed = run(https('sync.example.org'), { PULL_EXIT: '1' });
        expect(failed.status).toBe(1);
        expect(failed.stderr).toContain('Das Caddy-Image konnte nicht geladen werden: caddy:');
        expect(existsSync(srv)).toBe(false);
      });
    });

    it('waits for a healthy server, then probes https with the right curl flags', () => {
      withSandbox(({ run, log, srv }) => {
        const result = run(https('sync.example.org'));
        expect(result.status, result.stderr).toBe(0);
        const docker = log('docker');
        expect(docker).toContain(`compose -f ${srv}/compose.yaml ps -q server\n`);
        expect(docker).toContain('inspect --format {{.State.Health.Status}} cid1\n');
        expect(docker).toContain('up -d --remove-orphans\n');
        expect(docker).toContain('up --no-start --remove-orphans\n');
        const curl = log('curlargs').trim().split('\n');
        expect(curl).toHaveLength(1);
        expect(curl[0]).toBe("--fail --silent --show-error --max-time 5 --proto =https --resolve sync.example.org:443:127.0.0.1 https://sync.example.org/v1/info");
        expect(log('docker')).not.toContain('exec -T caddy');
      });
      withSandbox(({ run, log }) => {
        const result = run(https('box.local'));
        expect(result.status, result.stderr).toBe(0);
        expect(log('curlargs')).toContain('--insecure');
        expect(log('curlargs').match(/--insecure/g)).toHaveLength(1);
      });
    });

    it('stops only the server before run so that run containers never collide with its fixed address', () => {
      withSandbox(({ run, log }) => {
        expect(run(https('sync.example.org')).status).toBe(0);
        const docker = log('docker');
        expect(docker).not.toContain('compose.yaml stop\n');
        const stop = docker.indexOf('compose.yaml stop server\n');
        expect(stop).toBeGreaterThan(docker.indexOf('up --no-start'));
        expect(stop).toBeLessThan(docker.indexOf('--entrypoint test'));
      });
    });

    it('aborts with the logs when the server never becomes healthy', () => {
      withSandbox(({ run, log }) => {
        const result = run(https('sync.example.org'), { HEALTH: 'starting' });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Der Server meldet sich nicht als gesund (docker compose ps).');
        expect(log('docker')).toContain('logs --tail 40 server\n');
        expect(log('curlargs')).toBe('');
      });
    });

    it('aborts with a hint and the Caddy logs when HTTPS does not answer', () => {
      withSandbox(({ run, log }) => {
        const result = run(https('sync.example.org'), { INFO_BODY: '{"rendezvous":true,"origin":"https://other.example"}' });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('HTTPS antwortet nicht. Prüfe: zeigt der DNS-Name auf diesen Rechner, sind Port 80 und 443 von außen erreichbar, lässt die Firewall sie durch?');
        expect(log('docker')).toContain('logs --tail 40 caddy\n');
      });
    });

    it('names ports 80 and 443 when up fails', () => {
      withSandbox(({ run }) => {
        const result = run(https('sync.example.org'), { UP_NO_START_EXIT: '1' });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('docker compose up ist fehlgeschlagen (Port 80 oder 443 belegt? Der HTTPS-Modus braucht zusätzlich das Netz 172.31.87.0/24).');
        expect(result.stderr).not.toContain('127.0.0.1:');
      });
    });

    describe('fingerprint of the internal certificate', () => {
      it('prints the fingerprint read from the serving Caddy, on every run', () => {
        withSandbox(({ run, log }) => {
          const first = run(https('192.168.1.20'));
          expect(first.status, first.stderr).toBe(0);
          expect(first.stdout.split('\n')).toContain(`Zertifikat: intern, Fingerabdruck SHA-256: ${FIXTURE_FP}`);
          expect(log('docker')).toContain('exec -T caddy cat /data/caddy/certificates/local/192.168.1.20/192.168.1.20.crt\n');
          const second = run(['--image', IMAGE], { CONFIGURED: '1' });
          expect(second.status, second.stderr).toBe(0);
          expect(second.stdout.split('\n')).toContain(`Zertifikat: intern, Fingerabdruck SHA-256: ${FIXTURE_FP}`);
        });
      });

      it('aborts when the certificate lifetime is too short', () => {
        withSandbox(({ run }) => {
          const result = run(https('192.168.1.20'), { FP: 'short' });
          expect(result.status).toBe(1);
          expect(result.stderr).toContain("Das interne Zertifikat hat eine zu kurze Laufzeit; bitte einen DNS-Namen mit Let's Encrypt nutzen.");
          expect(result.stdout).not.toContain('Shellherd-Server läuft');
        });
      });

      it('aborts when the fingerprint has the wrong format or is empty', () => {
        for (const fp of ['', 'ab:cd', FIXTURE_FP.toLowerCase(), `${FIXTURE_FP}:00`]) {
          withSandbox(({ run }) => {
            const result = run(https('192.168.1.20'), { FP: fp });
            expect(result.status, fp).toBe(1);
            expect(result.stderr).toContain('Der Fingerabdruck des Zertifikats konnte nicht gelesen werden.');
          });
        }
      });

      it('never touches the certificate with Let\'s Encrypt', () => {
        withSandbox(({ run, log }) => {
          const result = run(https('sync.example.org'), { FP: 'short' });
          expect(result.status, result.stderr).toBe(0);
          expect(result.stdout).not.toContain('Fingerabdruck');
          expect(log('docker')).not.toContain(' exec ');
        });
      });
    });

    describe('output', () => {
      it('prints the Let\'s Encrypt block', () => {
        withSandbox(({ run, srv }) => {
          const result = run(https('sync.example.org'));
          expect(result.status, result.stderr).toBe(0);
          const c = `docker compose -f ${srv}/compose.yaml`;
          const lines = result.stdout.split('\n');
          const wanted = [
            `Shellherd-Server läuft: https://sync.example.org (Ordner ${srv}, Caddy auf Port 80 und 443)`,
            'Vault-Sync: Beta · ohne unabhängigen Sicherheitsreview.',
            "Zertifikat: Let's Encrypt, automatisch erneuert.",
            'Firewall: eingehend TCP 80 und 443 öffnen (80 nur für die Zertifikatsausstellung), z. B.',
            '  sudo ufw allow 80/tcp && sudo ufw allow 443/tcp        (Details: server/README.md, Abschnitt „Firewall und Netz“)',
            `Einrichtungscode (24 Stunden gültig, genau einmal): ${FIXTURE_CODE}`,
            'Nächste Schritte:',
            '  1. In Shellherd: Einstellungen → Allgemein → „Vault-Sync mit eigenem Server (Beta)“ einschalten.',
            '  2. Vault entsperren, Einstellungen → Vault → „Mit Server synchronisieren …“, Server-URL https://sync.example.org/ eingeben, „Neuen Zugang anlegen“ wählen und den Einrichtungscode eingeben. Dieser erste Zugang ist Admin. Den Wiederherstellungscode notieren.',
            '  3. Kollegen einladen: Einstellungen → Team → „Einladungslink erzeugen“. Jede Person legt damit ihren eigenen Zugang an.',
            'Neuer Einrichtungscode, falls abgelaufen:',
            `  ${c} stop server && ${c} run --rm -T server setup-code && ${c} up -d`,
            `Update: den Installationsbefehl erneut ausführen. Logs: ${c} logs server caddy`,
          ];
          for (const line of wanted) expect(lines, line).toContain(line);
          expect(lines.some((line) => line.includes('run --rm -T --entrypoint cat'))).toBe(false);
          // The beta line follows the "läuft" line directly; the order of the rest is fixed too.
          const positions = wanted.map((line) => lines.indexOf(line));
          expect([...positions].sort((a, b) => a - b)).toEqual(positions);
          expect(positions[1]).toBe(positions[0] + 1);
          expect(result.stdout).not.toContain('Fingerabdruck');
        });
      });

      it('prints the internal-certificate block', () => {
        withSandbox(({ run, srv }) => {
          const result = run(https('192.168.1.20'));
          expect(result.status, result.stderr).toBe(0);
          const lines = result.stdout.split('\n');
          for (const line of [
            `Shellherd-Server läuft: https://192.168.1.20 (Ordner ${srv}, Caddy auf Port 443)`,
            'Vault-Sync: Beta · ohne unabhängigen Sicherheitsreview.',
            `Zertifikat: intern, Fingerabdruck SHA-256: ${FIXTURE_FP}`,
            '  Shellherd zeigt diesen Fingerabdruck beim ersten Verbinden. Bestätige ihn nur, wenn er genau übereinstimmt.',
            'Firewall: eingehend TCP 443 öffnen, z. B.',
            '  sudo ufw allow 443/tcp        (Details: server/README.md, Abschnitt „Firewall und Netz“)',
          ]) expect(lines, line).toContain(line);
          expect(result.stdout).not.toContain('Port 80');
          expect(result.stdout).not.toContain('Let\'s Encrypt');
        });
      });

      it('never prints a firewall command that the installer would run, and never uses sudo itself', () => {
        withSandbox(({ run, log }) => {
          expect(run(https('sync.example.org')).status).toBe(0);
          expect(log('docker')).not.toMatch(/ufw|firewall|iptables/);
        });
      });
    });

    describe('repeated runs and mode changes', () => {
      it('takes mode, host and certificate mode from the state file without arguments', () => {
        withSandbox(({ run, read }) => {
          expect(run(https('sync.example.org', ['--email', 'admin@example.org'])).status).toBe(0);
          const compose = read('compose.yaml');
          const caddyfile = read('Caddyfile');
          const second = run(['--image', IMAGE], { CONFIGURED: '1' });
          expect(second.status, second.stderr).toBe(0);
          expect(second.stdout).not.toContain('Die Origin ändert sich');
          expect(second.stdout).not.toContain('Der Betriebsmodus ändert sich');
          expect(read('compose.yaml')).toBe(compose);
          expect(read('Caddyfile')).toBe(caddyfile);
          expect(read('shellherd-server.conf')).toContain('TLS=acme\nEMAIL=admin@example.org\n');
        });
      });

      it('keeps the stored certificate mode when --https repeats the same host', () => {
        withSandbox(({ run, read }) => {
          expect(run(https('sync.example.org', ['--tls', 'internal'])).status).toBe(0);
          expect(run(https('sync.example.org'), { CONFIGURED: '1' }).status).toBe(0);
          expect(read('shellherd-server.conf')).toContain('TLS=internal\n');
          expect(run(https('sync.example.org', ['--tls', 'acme']), { CONFIGURED: '1' }).status).toBe(0);
          expect(read('shellherd-server.conf')).toContain('TLS=acme\n');
        });
      });

      it('refuses --port on a stored HTTPS installation', () => {
        withSandbox(({ run }) => {
          expect(run(https('sync.example.org')).status).toBe(0);
          const result = run(['--port', '9000', '--image', IMAGE], { CONFIGURED: '1' });
          expect(result.status).toBe(1);
          expect(result.stderr).toContain('--https kann nicht mit --origin, --local oder --port kombiniert werden.');
        });
      });

      it('removes the old containers with the old file when the mode changes, and keeps the data', () => {
        withSandbox(({ run, log, logs }) => {
          expect(run(https('sync.example.org')).status).toBe(0);
          expect(log('docker')).not.toContain(' down ');
          const changed = run(['--origin', 'https://neu.example', '--image', IMAGE], { CONFIGURED: '1' });
          expect(changed.status, changed.stderr).toBe(0);
          expect(changed.stdout).toContain('Der Betriebsmodus ändert sich; die bisherigen Container werden ersetzt (Daten bleiben erhalten).');
          const docker = log('docker');
          expect(docker).toMatch(/compose\.yaml down --remove-orphans\n/);
          expect(docker).not.toMatch(/ down .*-v/);
          expect(docker.indexOf(' down ')).toBeLessThan(docker.lastIndexOf('up --no-start'));
          // The stub copied compose.yaml at the moment of "down": it was still the HTTPS file.
          expect(readFileSync(join(logs, 'compose-at-down'), 'utf8')).toContain('  caddy:');
        });
      });

      it('replaces the containers in both directions between local, proxy and https', () => {
        for (const [first, second] of [
          [['--local'], ['--https', 'sync.example.org']],
          [['--origin', 'https://a.example'], ['--https', '192.168.1.20']],
          [['--local'], ['--origin', 'https://a.example']],
        ]) {
          withSandbox(({ run, log, read }) => {
            expect(run([...first, '--image', IMAGE]).status).toBe(0);
            const result = run([...second, '--image', IMAGE], { CONFIGURED: '1' });
            expect(result.status, result.stderr).toBe(0);
            expect(result.stdout).toContain('Der Betriebsmodus ändert sich');
            expect(log('docker')).toMatch(/compose\.yaml down --remove-orphans\n/);
            expect(read('shellherd-server.conf')).toContain(`MODE=${second[0] === '--https' ? 'https' : 'proxy'}\n`);
          });
        }
      });

      it('restarts Caddy only when the Caddyfile changed', () => {
        withSandbox(({ run, log }) => {
          expect(run(https('sync.example.org')).status).toBe(0);
          expect(log('docker')).not.toContain(' restart ');
          expect(run(['--image', IMAGE], { CONFIGURED: '1' }).status).toBe(0);
          expect(log('docker')).not.toContain(' restart ');
          expect(run(https('sync.example.org', ['--email', 'admin@example.org']), { CONFIGURED: '1' }).status).toBe(0);
          expect(log('docker')).toMatch(/compose\.yaml restart caddy\n/);
        });
      });
    });

    describe('state file', () => {
      const conf = (lines) => `# Written by install-server.sh. Not read by Docker Compose.\n${lines.join('\n')}\n`;
      const base = ['ACCOUNT=shellherd', `IMAGE=${IMAGE}`, 'VERSION=local'];

      it('still accepts state files written before the HTTPS mode existed', () => {
        withSandbox(({ run, srv }) => {
          expect(run(['--origin', 'https://sync.example.home', '--image', IMAGE]).status).toBe(0);
          writeFileSync(join(srv, 'shellherd-server.conf'), conf(['MODE=proxy', 'ORIGIN=https://sync.example.home', 'PORT=8787', ...base]));
          const result = run(['--image', IMAGE], { CONFIGURED: '1' });
          expect(result.status, result.stderr).toBe(0);
          expect(result.stdout).not.toContain('Der Betriebsmodus ändert sich');
        });
      });

      it('rejects a corrupt HTTPS state file and keys in the wrong mode', () => {
        withSandbox(({ run, srv, log }) => {
          mkdirSync(srv);
          writeFileSync(join(srv, 'compose.yaml'), 'services: {}\n');
          const bad = [
            ['MODE=https', 'ORIGIN=https://sync.example.org', 'PORT=8787', ...base],
            ['MODE=https', 'ORIGIN=https://sync.example.org', 'PORT=8787', ...base, 'TLS=other'],
            ['MODE=https', 'ORIGIN=https://sync.example.org:8443', 'PORT=8787', ...base, 'TLS=acme'],
            ['MODE=https', 'ORIGIN=https://127.0.0.1', 'PORT=8787', ...base, 'TLS=internal'],
            ['MODE=https', 'ORIGIN=https://10.0.0.1', 'PORT=8787', ...base, 'TLS=acme'],
            ['MODE=https', 'ORIGIN=https://sync.example.org', 'PORT=8787', ...base, 'TLS=internal', 'EMAIL=a@b.example'],
            ['MODE=https', 'ORIGIN=https://sync.example.org', 'PORT=8787', ...base, 'TLS=acme', 'EMAIL=nope'],
            ['MODE=https', 'ORIGIN=https://sync.example.org', 'PORT=8787', ...base, 'TLS=acme', 'TLS=acme'],
            ['MODE=https', 'ORIGIN=https://sync.example.org', 'PORT=8787', ...base, 'TLS=acme', 'HOST=sync.example.org'],
            ['MODE=local', 'ORIGIN=http://127.0.0.1:8787', 'PORT=8787', ...base, 'TLS=internal'],
            ['MODE=proxy', 'ORIGIN=https://a.example', 'PORT=8787', ...base, 'EMAIL='],
          ];
          for (const lines of bad) {
            writeFileSync(join(srv, 'shellherd-server.conf'), conf(lines));
            const result = run(['--image', IMAGE]);
            expect(result.status, lines.join(' ')).toBe(1);
            expect(result.stderr, lines.join(' ')).toContain('shellherd-server.conf ist beschädigt');
          }
          expect(log('docker')).toBe('');
        });
      });

      it('accepts an empty EMAIL with Let\'s Encrypt', () => {
        withSandbox(({ run, srv }) => {
          expect(run(https('sync.example.org')).status).toBe(0);
          expect(readFileSync(join(srv, 'shellherd-server.conf'), 'utf8')).toContain('TLS=acme\nEMAIL=\n');
          expect(run(['--image', IMAGE], { CONFIGURED: '1' }).status).toBe(0);
        });
      });
    });
  });
});
