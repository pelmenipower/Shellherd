export const VERSION_RE: RegExp;
export function isVersion(value: unknown): value is string;
export function compareVersions(a: string, b: string): number;
export function maxVersion(values: Iterable<string | undefined>): string | undefined;
