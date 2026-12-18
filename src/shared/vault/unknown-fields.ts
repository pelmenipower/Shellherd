import { z } from 'zod';
import type { Vault, VaultNode } from './types';
import {
  AiProviderSchema, AiSettingsSchema, AuthenticationSchema, AutoUploadBindingSchema, ConnectionNodeSchema, ConnectionTimeoutsSchema,
  ContainersOptionsSchema, FolderNodeSchema, KubeconfigSchema, LoginSchema, PortForwardSchema, RdpOptionsSchema, TerminalSettingsSchema,
  TreeActionBindingSchema, TreeActionsSchema, VaultSchema, VaultSettingsSchema, ViewColorsSchema, WorkspaceSchema,
} from './schema';

type Obj = Record<string, unknown>;
type Keys = ReadonlySet<string>;

// Key sets are computed on first use only: schema.ts imports connections.ts, so nothing here may touch a schema at module load.
const shapes = new WeakMap<object, Keys>();

/**
 * Declared keys of an object schema. Unwraps ZodOptional; any other non-ZodObject throws Error('shapeOf: not an object schema'),
 * so a Zod API change fails the tests instead of treating every key as unknown.
 */
export function shapeOf(schema: z.ZodType): ReadonlySet<string> {
  const cached = shapes.get(schema);
  if (cached) return cached;
  let inner: unknown = schema;
  while (inner instanceof z.ZodOptional) inner = inner.unwrap();
  if (!(inner instanceof z.ZodObject)) throw new Error('shapeOf: not an object schema');
  const keys: Keys = new Set(Object.keys(inner.shape));
  shapes.set(schema, keys);
  return keys;
}

/** Declared keys of the option whose discriminant schema `shape[key]` accepts `value`; undefined if no option does. */
export function variantShapeOf(options: readonly z.ZodType[], key: string, value: unknown): ReadonlySet<string> | undefined {
  for (const option of options) {
    let inner: unknown = option;
    while (inner instanceof z.ZodOptional) inner = inner.unwrap();
    if (!(inner instanceof z.ZodObject)) throw new Error('shapeOf: not an object schema');
    const discriminant = (inner.shape as Record<string, z.ZodType | undefined>)[key];
    if (discriminant?.safeParse(value).success) return shapeOf(option);
  }
  return undefined;
}

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const has = (object: Obj, key: string): boolean => Object.prototype.hasOwnProperty.call(object, key);
const get = (object: Obj, key: string): unknown => (has(object, key) ? object[key] : undefined);

type Visit = (previous: Obj, next: Obj, declared: Keys) => void;

/**
 * Counterpart lookup by id. Ids that occur more than once in `list` are ambiguous and match nothing.
 * With `self` (one tree walked against itself) every item is its own counterpart, ids are not consulted.
 */
type Find = (item: Obj) => Obj | undefined;
function finder(list: unknown, self: boolean): Find {
  if (self) return item => item;
  const index = new Map<unknown, Obj | null>();
  if (Array.isArray(list)) for (const item of list) if (isObj(item)) index.set(item.id, index.has(item.id) ? null : item);
  return item => index.get(item.id) ?? undefined;
}

/** Flat index of all nodes by id over the whole tree (null = duplicate id); `children` is only traversed, never an anchor. */
function nodeIndex(nodes: unknown, into = new Map<unknown, Obj | null>()): Map<unknown, Obj | null> {
  if (!Array.isArray(nodes)) return into;
  for (const node of nodes) {
    if (!isObj(node)) continue;
    into.set(node.id, into.has(node.id) ? null : node);
    if (node.type === 'folder') nodeIndex(node.children, into);
  }
  return into;
}

function eachNode(nodes: unknown, each: (node: Obj) => void): void {
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    if (!isObj(node)) continue;
    each(node);
    if (node.type === 'folder') eachNode(node.children, each);
  }
}

/** Visits every anchor present as a plain object in both trees (table in the design); parents before children. `previous === next` visits each object with itself. */
function walk(previous: Vault, next: Vault, visit: Visit): void {
  const self = previous === next;
  const pair = (p: unknown, n: unknown, declared: Keys | undefined): p is Obj => {
    if (!declared || !isObj(p) || !isObj(n)) return false;
    visit(p, n, declared);
    return true;
  };
  const prev = previous as unknown as Obj;
  const nxt = next as unknown as Obj;

  pair(prev, nxt, shapeOf(VaultSchema));
  const sp = get(prev, 'settings');
  const sn = get(nxt, 'settings');
  if (pair(sp, sn, shapeOf(VaultSettingsSchema))) {
    const p = sp as Obj;
    const n = sn as Obj;
    pair(get(p, 'terminal'), get(n, 'terminal'), shapeOf(TerminalSettingsSchema));
    pair(get(p, 'viewColors'), get(n, 'viewColors'), shapeOf(ViewColorsSchema));
    pair(get(p, 'timeouts'), get(n, 'timeouts'), shapeOf(ConnectionTimeoutsSchema));
    const tp = get(p, 'treeActions');
    const tn = get(n, 'treeActions');
    if (pair(tp, tn, shapeOf(TreeActionsSchema))) {
      for (const group of shapeOf(TreeActionsSchema)) pair(get(tp as Obj, group), get(tn as Obj, group), shapeOf(TreeActionBindingSchema));
    }
  }

  const ap = get(prev, 'ai');
  const an = get(nxt, 'ai');
  if (pair(ap, an, shapeOf(AiSettingsSchema))) {
    const providers = finder(get(ap as Obj, 'providers'), self);
    const list = get(an as Obj, 'providers');
    if (Array.isArray(list)) for (const n of list) if (isObj(n)) pair(providers(n), n, shapeOf(AiProviderSchema));
  }

  const before = self ? undefined : nodeIndex(prev.nodes);
  eachNode(nxt.nodes, n => {
    const p = before ? before.get(n.id) : n;
    if (!p || p.type !== n.type) return;
    if (n.type === 'folder') { pair(p, n, shapeOf(FolderNodeSchema)); return; }
    if (n.type !== 'connection' || p.protocol !== n.protocol) return;
    const own = variantShapeOf(ConnectionNodeSchema.options, 'protocol', n.protocol);
    if (!pair(p, n, own) || !own) return;
    // Sub-anchors only where the node's own schema declares them; an unknown field of the same name is just data.
    if (own.has('authentication') && isObj(p.authentication) && isObj(n.authentication) && p.authentication.method === n.authentication.method)
      pair(p.authentication, n.authentication, variantShapeOf(AuthenticationSchema.options, 'method', n.authentication.method));
    if (own.has('rdp')) pair(p.rdp, n.rdp, shapeOf(RdpOptionsSchema));
    if (own.has('kubeconfig') && isObj(p.kubeconfig) && isObj(n.kubeconfig) && p.kubeconfig.source === n.kubeconfig.source)
      pair(p.kubeconfig, n.kubeconfig, variantShapeOf(KubeconfigSchema.options, 'source', n.kubeconfig.source));
    if (own.has('login')) pair(p.login, n.login, shapeOf(LoginSchema));
    if (own.has('containers')) pair(p.containers, n.containers, shapeOf(ContainersOptionsSchema));
    if (own.has('timeouts')) pair(p.timeouts, n.timeouts, shapeOf(ConnectionTimeoutsSchema));
    if (own.has('forwards') && Array.isArray(n.forwards)) {
      const old = finder(p.forwards, self);
      for (const f of n.forwards) {
        const o = isObj(f) ? old(f) : undefined;
        if (isObj(f) && o && o.kind === f.kind) pair(o, f, variantShapeOf(PortForwardSchema.options, 'kind', f.kind));
      }
    }
    if (own.has('autoUpload') && Array.isArray(n.autoUpload)) {
      const old = finder(p.autoUpload, self);
      for (const b of n.autoUpload) if (isObj(b)) pair(old(b), b, shapeOf(AutoUploadBindingSchema));
    }
  });

  const workspaces = finder(prev.workspaces, self);
  if (Array.isArray(nxt.workspaces)) for (const n of nxt.workspaces) if (isObj(n)) pair(workspaces(n), n, shapeOf(WorkspaceSchema));
}

/**
 * Re-adds what a renderer editor dropped. For every anchor present as a plain object in both `previous` and `next`
 * (same identity, table below), each own key k of the previous object is copied with structuredClone when
 *   (k is not declared by the anchor's schema, or k === 'device') and (next has no own k, or next[k] === undefined)
 *   and previous[k] !== undefined and k is not '__proto__' | 'constructor' | 'prototype'.
 * Declared keys never come back. Absent anchors in `next` are never created. Pure: mutates neither argument and
 * returns a deep copy of `next`.
 */
export function preserveUnknownFields(previous: Vault, next: Vault): Vault {
  const result = structuredClone(next);
  walk(previous, result, (p, n, declared) => {
    for (const k of Object.keys(p)) {
      if (FORBIDDEN.has(k) || (declared.has(k) && k !== 'device')) continue;
      if (p[k] === undefined || (has(n, k) && n[k] !== undefined)) continue;
      n[k] = structuredClone(p[k]);
    }
  });
  return result;
}

/** Drops every undeclared key and `device` from all anchors of a deep copy. */
function stripped<T>(value: T, vaultOf: (copy: T) => Vault): T {
  const copy = structuredClone(value);
  const vault = vaultOf(copy);
  walk(vault, vault, (p, _n, declared) => {
    for (const k of Object.keys(p)) if (!declared.has(k) || k === 'device') delete p[k];
  });
  return copy;
}

/** Deep copy with only declared keys at every anchor and without `device`; for redaction towards secondary windows. */
export function knownNodeFields(nodes: VaultNode[]): VaultNode[] {
  // Only the node anchors are in play: wrap the nodes in a shell whose other parts never match.
  const shell = { nodes } as unknown as Vault;
  return stripped(shell, copy => copy).nodes;
}

/** Like knownNodeFields for the whole vault: root, settings anchors, ai, nodes, workspaces (top level only). */
export function knownVaultFields(vault: Vault): Vault {
  return stripped(vault, copy => copy);
}
