/** A size for people: GB from 0.1 GB up, MB below that, KB for small files. */
export function formatBytes(b: number): string {
  if (!b) return '0 KB';
  if (b >= 1e8) return `${(b / 1e9).toFixed(b >= 1e10 ? 0 : 1)} GB`;
  if (b >= 1e5) return `${(b / 1e6).toFixed(b >= 1e7 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(b / 1e3))} KB`;
}
