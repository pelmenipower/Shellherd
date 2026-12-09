import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW_COLORS, VIEW_COLORS, effectiveViewColors } from './view-colors';

describe('effectiveViewColors', () => {
  it('defaults without settings', () => {
    expect(effectiveViewColors()).toEqual({ terminal: 'none', files: 'red', containers: 'blue', kubernetes: 'yellow', rdp: 'none' });
    expect(effectiveViewColors({})).toEqual(DEFAULT_VIEW_COLORS);
  });
  it('merges a partial object', () => {
    expect(effectiveViewColors({ viewColors: { files: 'green' } })).toEqual({ ...DEFAULT_VIEW_COLORS, files: 'green' });
  });
  it('falls back to the default for an invalid value', () => {
    expect(effectiveViewColors({ viewColors: { files: 'pink' as never, rdp: 'violet' } })).toEqual({ ...DEFAULT_VIEW_COLORS, rdp: 'violet' });
  });
  it('returns a new object each time', () => {
    const a = effectiveViewColors();
    expect(a).not.toBe(DEFAULT_VIEW_COLORS);
    expect(effectiveViewColors()).not.toBe(a);
  });
  it('knows seven colors', () => expect(VIEW_COLORS).toHaveLength(7));
});
