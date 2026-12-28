/**
 * Smart Arabic & English substring search utility.
 * - Normalizes Arabic letter variants (أ/إ/آ -> ا, ة -> ه, ى/ئ -> ي, ؤ -> و)
 * - Removes Arabic diacritics & tatweel
 * - Normalizes Arabic-Indic (٠-٩) & Persian (۰-۹) digits to Western digits (0-9)
 * - Matches ANY part of the text across multiple fields, and supports multi-word
 *   fragments in any order (e.g. "احمد 99" or "hp 85" or "لاب توب").
 */
export function normalizeSmartText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function smartMatch(
  query: string,
  ...fields: (string | number | null | undefined)[]
): boolean {
  const normQuery = normalizeSmartText(query);
  if (!normQuery) return true;

  const haystack = normalizeSmartText(fields.filter((f) => f !== null && f !== undefined).join(' '));
  if (!haystack) return false;

  // Direct substring match
  if (haystack.includes(normQuery)) return true;

  // Space-collapsed substring match (e.g. "لابتوب" <-> "لاب توب")
  const compactHaystack = haystack.replace(/\s+/g, '');
  const compactQuery = normQuery.replace(/\s+/g, '');
  if (compactQuery && compactHaystack.includes(compactQuery)) return true;

  // Multi-token match: every typed word/fragment must appear anywhere in the haystack
  const tokens = normQuery.split(' ').filter(Boolean);
  if (tokens.length > 1) {
    return tokens.every((tok) => haystack.includes(tok) || compactHaystack.includes(tok));
  }

  return false;
}
