import { VIEW_KINDS, type ViewKind } from '../view-kind';
import type { VaultSettings } from './types';

export type ViewColor = 'none' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'violet';
export const VIEW_COLORS = ['none', 'red', 'orange', 'yellow', 'green', 'blue', 'violet'] as const satisfies readonly ViewColor[];
export const DEFAULT_VIEW_COLORS: Readonly<Record<ViewKind, ViewColor>> = { terminal: 'none', files: 'red', containers: 'blue', kubernetes: 'yellow', rdp: 'none' };

/** Per kind: the vault's value if it is in VIEW_COLORS, else the default. Always a new object with all five kinds. */
export function effectiveViewColors(settings?: Pick<VaultSettings, 'viewColors'>): Record<ViewKind, ViewColor> {
  const result = { ...DEFAULT_VIEW_COLORS };
  for (const kind of VIEW_KINDS) {
    const value = settings?.viewColors?.[kind];
    if (value !== undefined && (VIEW_COLORS as readonly string[]).includes(value)) result[kind] = value;
  }
  return result;
}
