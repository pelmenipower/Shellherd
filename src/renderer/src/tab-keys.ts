/** Keys a tab list handles: arrows wrap around, Home/End jump to the ends. */
export const TAB_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End'] as const;

/** Index of the tab to activate for `key` in a list of `count` tabs (current = focused tab); null = key not handled or count < 1. */
export function nextTabIndex(key: string, current: number, count: number): number | null {
  if (count < 1 || !(TAB_KEYS as readonly string[]).includes(key)) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return (current + (key === 'ArrowRight' ? 1 : -1) + count) % count;
}
