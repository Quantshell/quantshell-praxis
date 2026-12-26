import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url)); // the folder of this copy
export const { version: VERSION } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

/** Which version is newer: above 0 when `a` is. A version without "-preview" comes after its previews. */
export function compareVersions(a, b) {
  const parts = (text) => { const [main, early] = String(text).split(/-(.*)/); return [main.split('.').map(Number), early?.split('.') ?? null]; };
  const [[one, early], [two, other]] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i += 1) if ((one[i] ?? 0) !== (two[i] ?? 0)) return (one[i] ?? 0) - (two[i] ?? 0);
  if (!early || !other) return (early ? 0 : 1) - (other ? 0 : 1);
  for (let i = 0; i < Math.max(early.length, other.length); i += 1) {
    const order = String(early[i] ?? '').localeCompare(String(other[i] ?? ''), 'en', { numeric: true });
    if (order) return order;
  }
  return 0;
}
