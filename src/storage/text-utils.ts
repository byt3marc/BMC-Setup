/**
 * Formats a Date as compact UTC `YYYY-MM-DD HH:mm`.
 */
export function formatCompactTimestamp(date: Date = new Date()): string {
  const iso = date.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

/**
 * Collapses newlines and trims text for single-line Markdown list items or headings.
 */
export function sanitizeSingleLine(text: string): string {
  return text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Computes the next sequential ID (e.g., `T4`, `N3`, `P2`) from existing IDs.
 */
export function nextPrefixedId(prefix: string, existingIds: Iterable<string>): string {
  let maxNum = 0;
  const pattern = new RegExp(`^${prefix}(\\d+)$`, 'i');
  for (const id of existingIds) {
    const match = id.match(pattern);
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (num > maxNum) {
        maxNum = num;
      }
    }
  }
  return `${prefix}${maxNum + 1}`;
}
