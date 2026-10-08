/**
 * Two-letter initials for an avatar: first letter of the first and last word.
 *
 * Brackets, digits and punctuation are dropped first, so "Oli (Test)" gives
 * "OT" rather than "O(". Works for any script that has no letter case (an
 * Ethiopic name keeps its first characters).
 */
export function initials(name?: string | null): string {
  const words = (name ?? '')
    .replace(/[()[\]{}.,'"`_\-–—/\\#@&+*!?:;0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  const first = Array.from(words[0])[0] ?? '';
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] ?? '' : '';
  return (first + last).toUpperCase();
}
