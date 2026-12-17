// Starts a change: reads .batch, creates a UUID and prints branch, ledger and spec names (see CONTRIBUTING.md).
// Usage: node scripts/new-change.mjs <feature|fix|refactor|docs> "<Thema>" [--write]
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TYPES = ['feature', 'fix', 'refactor', 'docs'];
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

/** Names that belong to one change; `id` (first 8 hex digits of the UUID) keeps paths short and unique. */
export function changePaths({ batch, type, topic, uuid }) {
  if (!TYPES.includes(type)) throw new Error(`Typ muss ${TYPES.join(', ')} sein, nicht "${type}"`);
  if (!UUID_RE.test(uuid)) throw new Error(`Ungültige UUID "${uuid}"`);
  const id = uuid.slice(0, 8);
  return {
    id,
    uuid,
    branch: `claude/${batch}/${type}/${topic}`,
    ledger: `.superpowers/sdd/${batch}/${id}-${topic}/progress.md`,
    specPrefix: `docs/superpowers/specs/${batch}/${id}-${topic}`,
  };
}

function main(argv) {
  const [type, title, flag] = argv;
  if (!type || !title) throw new Error('Aufruf: node scripts/new-change.mjs <feature|fix|refactor|docs> "<Thema>" [--write]');
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const batch = readBatch(readFileSync(join(root, '.batch'), 'utf8'));
  const paths = changePaths({ batch, type, topic: slugify(title), uuid: randomUUID() });
  if (flag === '--write') {
    const ledger = join(root, paths.ledger);
    if (existsSync(ledger)) throw new Error(`${paths.ledger} existiert schon`);
    mkdirSync(dirname(ledger), { recursive: true });
    writeFileSync(ledger, `# Ledger: ${title}\n\nChange-ID: ${paths.uuid}\nBatch: ${batch}\nBranch: \`${paths.branch}\`\n\n## Auftrag\n\n## Stand\n\n## Rulings\n`);
  }
  console.log(JSON.stringify(paths, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
