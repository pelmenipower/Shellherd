import type { ConnectionNode, Vault, VaultNode } from './types';

/** `held` is a subset of `changed`: connections newly disabled by this sync. Ids sorted ascending. */
export interface ConnectionDelta { changed: string[]; removed: string[]; held: string[] }
export const EMPTY_DELTA: ConnectionDelta = { changed: [], removed: [], held: [] };

/** JSON with object keys sorted at every depth; `undefined` values vanish like in JSON.stringify. */
function canonical(value: unknown): string {
  const sort = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(sort);
    if (typeof item === 'object' && item !== null) {
      return Object.fromEntries(Object.entries(item as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, inner]) => [key, sort(inner)]));
    }
    return item;
  };
  return JSON.stringify(sort(value));
}

/** Canonical JSON (sorted keys) of the fields that decide where a connection goes and how it authenticates. */
export function connectionTarget(node: ConnectionNode): string {
  const raw = node as unknown as Record<string, unknown>;
  const target: Record<string, unknown> = {};
  for (const key of ['protocol', 'host', 'port', 'username', 'jumpHost', 'tool', 'command', 'context', 'namespace', 'accessHosts']) {
    if (raw[key] !== undefined) target[key] = raw[key];
  }
  const authentication = raw.authentication as { method?: string } | undefined;
  if (authentication?.method !== undefined) target.authenticationMethod = authentication.method;
  const domain = (raw.rdp as { domain?: string } | undefined)?.domain;
  if (domain !== undefined) target.rdpDomain = domain;
  if (raw.kubeconfig !== undefined) {
    const { path: _path, ...kubeconfig } = raw.kubeconfig as Record<string, unknown>;
    target.kubeconfig = kubeconfig;
  }
  return canonical(target);
}

const IGNORED = new Set(['name', 'comment', 'tags', 'color', 'icon', 'timeouts', 'argoUrl', 'harborUrl']);

function connections(nodes: VaultNode[], into = new Map<string, ConnectionNode>()): Map<string, ConnectionNode> {
  for (const node of nodes) {
    if (node.type === 'folder') connections(node.children, into);
    else into.set(node.id, node);
  }
  return into;
}

const significant = (node: ConnectionNode): string =>
  canonical(Object.fromEntries(Object.entries(node).filter(([key]) => !IGNORED.has(key))));

/** Main-only source of truth for "connection changed" hints (R-KS-5, K11). Ids sorted ascending. */
export function connectionDelta(before: Vault, after: Vault): ConnectionDelta {
  const old = connections(before.nodes);
  const next = connections(after.nodes);
  const changed = new Set<string>();
  const removed: string[] = [];
  const held: string[] = [];
  for (const [id, node] of old) {
    const current = next.get(id);
    if (!current) { removed.push(id); continue; }
    if (significant(node) !== significant(current)) changed.add(id);
    if (node.disabled !== true && current.disabled === true) { changed.add(id); held.push(id); }
  }
  // One level of dependents: tabs behind a changed jump host or access host run differently on the next connect.
  const roots = new Set(changed);
  for (const [id, current] of next) {
    if (!old.has(id) || changed.has(id)) continue;
    const hosts = [(current as { jumpHost?: string }).jumpHost, ...((current as { accessHosts?: string[] }).accessHosts ?? [])];
    if (hosts.some(host => host !== undefined && roots.has(host))) changed.add(id);
  }
  const sorted = (ids: Iterable<string>) => [...ids].sort();
  return { changed: sorted(changed), removed: sorted(removed), held: sorted(held) };
}
