import type { ErrorCode } from '../errors';
import { compareVersions, isVersion, maxVersion } from '../version-compare.mjs';

export interface RequiredVersionRule { readonly since: string; uses(document: Readonly<Record<string, unknown>>): boolean }

/** First version that reads `minAppVersion`; values at or below it mean nothing to any reader and are never written. */
export const MIN_APP_VERSION_FLOOR = '0.46.0';

const record = (value: unknown): Readonly<Record<string, unknown>> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

/**
 * Whoever writes a new discriminant or enum value into the vault adds a rule here with the version that first reads it.
 * The 0.32.0 rule is the template; because of the floor it never writes anything.
 */
export const REQUIRED_VERSION_RULES: readonly RequiredVersionRule[] = [
  {
    since: '0.32.0',
    uses: document => {
      let used = false;
      eachConnection(document, node => {
        const source = record(node.kubeconfig)?.source;
        if (source === 'inline' || source === 'file') used = true;
      });
      return used;
    },
  },
];

/** Visits every connection node (folders recursively); tolerant of malformed input. */
export function eachConnection(document: unknown, visit: (node: Readonly<Record<string, unknown>>) => void): void {
  const walk = (nodes: unknown, depth: number): void => {
    if (!Array.isArray(nodes) || depth > 64) return;
    for (const item of nodes) {
      const node = record(item);
      if (!node) continue;
      if (node.type === 'folder') walk(node.children, depth + 1);
      else visit(node);
    }
  };
  walk(record(document)?.nodes, 0);
}

/** Largest `since` of a matching rule; undefined for no match or a non-object document. */
export function requiredAppVersion(document: unknown, rules: readonly RequiredVersionRule[] = REQUIRED_VERSION_RULES): string | undefined {
  const root = record(document);
  if (!root) return undefined;
  return maxVersion(rules.filter(rule => rule.uses(root)).map(rule => rule.since));
}

/** `required` only when it is greater than MIN_APP_VERSION_FLOOR, else undefined. */
export function effectiveMinAppVersion(required: string | undefined): string | undefined {
  return required !== undefined && isVersion(required) && compareVersions(required, MIN_APP_VERSION_FLOOR) > 0 ? required : undefined;
}

/** Own property `minAppVersion` of a plain object when isVersion, else undefined (an invalid value counts as absent). */
export function minAppVersionOf(value: unknown): string | undefined {
  const root = record(value);
  if (!root || !Object.hasOwn(root, 'minAppVersion')) return undefined;
  const need = root.minAppVersion;
  return isVersion(need) ? need : undefined;
}

/** True when `need` is set and greater than `appVersion`. */
export function needsNewerApp(need: string | undefined, appVersion: string): boolean {
  return need !== undefined && compareVersions(need, appVersion) > 0;
}

export const VAULT_NEEDS_NEWER_APP = 'core.vaultNeedsNewerApp' as const satisfies ErrorCode;
