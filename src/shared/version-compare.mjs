// Plain JS, no build-time defines: imported by the server image, scripts and the app.
/** x.y.z, each part 0 or 1-9999 without leading zeros. */
export const VERSION_RE = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;

export function isVersion(value) { return typeof value === 'string' && VERSION_RE.test(value); }

/** Negative, zero or positive like a sort comparator; missing parts count as 0. */
export function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

/** Largest valid version of the iterable; invalid entries and undefined are skipped. */
export function maxVersion(values) {
  let best;
  for (const value of values) if (isVersion(value) && (best === undefined || compareVersions(value, best) > 0)) best = value;
  return best;
}
