// Starts a change: reads .batch, creates a UUID and prints branch, ledger and spec names (see CONTRIBUTING.md).
// Usage: node scripts/new-change.mjs <feature|fix|refactor|docs|hotfix> "<Thema>" [--write] [--next]
//        node scripts/new-change.mjs cut   (starts a new batch: writes a fresh short UUID to .batch)
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TYPES = ['feature', 'fix', 'refactor', 'docs', 'hotfix'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SEGMENT_RE = /^[a-z0-9][a-z0-9._-]*$/i;

/** Lowercase ASCII words joined by dashes; German umlauts and ß are spelled out. */
export function slugify(text) {
  const slug = text.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!slug) throw new Error(`Thema "${text}" ergibt keinen gültigen Namen`);
  return slug;
}

/** Content of .batch, trimmed; it must be usable as one branch path segment. */
export function readBatch(content) {
  const batch = content.trim();
  if (!SEGMENT_RE.test(batch) || batch.includes('..')) throw new Error(`.batch enthält keinen gültigen Batch-Namen: "${batch}"`);
  return batch;
}

/**
 * Names that belong to one change; `id` (first 8 hex digits of the UUID) keeps names short and unique, also in the branch.
 * A hotfix bypasses the batch (`claude/hotfix/…`); `next` files work for the next batch before the cut (`claude/next/…`).
 */
export function changePaths({ batch, type, topic, uuid, next = false }) {
  if (!TYPES.includes(type)) throw new Error(`Typ muss ${TYPES.join(', ')} sein, nicht "${type}"`);
  if (!UUID_RE.test(uuid)) throw new Error(`Ungültige UUID "${uuid}"`);
  const id = uuid.slice(0, 8);
  const folder = type === 'hotfix' ? 'hotfix' : next ? 'next' : batch;
  return {
    id,
    uuid,
    branch: type === 'hotfix' ? `claude/hotfix/${id}-${topic}` : `claude/${folder}/${type}/${id}-${topic}`,
    ledger: `.superpowers/sdd/${folder}/${id}-${topic}/progress.md`,
    specPrefix: `docs/superpowers/specs/${folder}/${id}-${topic}`,
  };
}

/** A batch name is a short UUID: the first 8 hex digits of a v4 UUID. */
export function newBatchId(uuid = randomUUID()) {
  if (!UUID_RE.test(uuid)) throw new Error(`Ungültige UUID "${uuid}"`);
  return uuid.slice(0, 8);
}

/** `cut` alone, or `<typ> "<Thema>"` plus optional `--write` and `--next`; anything else is an error, so a typo never passes silently. */
export function parseArgs(argv) {
  if (argv[0] === 'cut') {
    if (argv.length > 1) throw new Error('cut nimmt keine weiteren Argumente');
    return { cut: true };
  }
  const [type, title, ...flags] = argv;
  if (!type || !title || title.startsWith('--')) throw new Error('Aufruf: node scripts/new-change.mjs <feature|fix|refactor|docs|hotfix> "<Thema>" [--write] [--next]');
  const unknown = flags.filter(flag => flag !== '--write' && flag !== '--next');
  if (unknown.length) throw new Error(`Unbekannte Option: ${unknown.join(' ')}`);
  return { type, title, write: flags.includes('--write'), next: flags.includes('--next') };
}

function main(argv) {
  const args = parseArgs(argv);
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  if (args.cut) {
    const batch = newBatchId();
    writeFileSync(join(root, '.batch'), `${batch}
`);
    console.log(JSON.stringify({ batch }, null, 2));
    return;
  }
  const { type, title, write, next } = args;
  const batch = readBatch(readFileSync(join(root, '.batch'), 'utf8'));
  const paths = changePaths({ batch, type, topic: slugify(title), uuid: randomUUID(), next });
  if (write) {
    const ledger = join(root, paths.ledger);
    if (existsSync(ledger)) throw new Error(`${paths.ledger} existiert schon`);
    mkdirSync(dirname(ledger), { recursive: true });
    writeFileSync(ledger, `# Ledger: ${title}

Change-ID: ${paths.uuid}
Batch: ${batch}
Branch: \`${paths.branch}\`

## Auftrag

## Stand

## Rulings
`);
  }
  console.log(JSON.stringify(paths, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
