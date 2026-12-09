export function transactionDisplayName(value: unknown, fallback = '—'): string {
  const cleaned = String(value ?? '')
    .replace(/\bdemo\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s·–—-]+|[\s·–—-]+$/g, '')
    .trim();

  return cleaned || fallback;
}
