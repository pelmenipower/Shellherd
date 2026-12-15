import { describe, expect, it } from 'vitest';
import { nextTabIndex } from './tab-keys';

describe('nextTabIndex', () => {
  it('moves with the arrows and wraps at both ends', () => {
    expect(nextTabIndex('ArrowRight', 1, 4)).toBe(2);
    expect(nextTabIndex('ArrowRight', 3, 4)).toBe(0);
    expect(nextTabIndex('ArrowLeft', 2, 4)).toBe(1);
    expect(nextTabIndex('ArrowLeft', 0, 4)).toBe(3);
  });
  it('jumps to the ends with Home and End', () => {
    expect(nextTabIndex('Home', 3, 6)).toBe(0);
    expect(nextTabIndex('End', 0, 6)).toBe(5);
  });
  it('ignores other keys and empty lists', () => {
    expect(nextTabIndex('ArrowUp', 0, 3)).toBeNull();
    expect(nextTabIndex('Tab', 0, 3)).toBeNull();
    expect(nextTabIndex('ArrowRight', 0, 0)).toBeNull();
    expect(nextTabIndex('Home', 0, 0)).toBeNull();
  });
});
