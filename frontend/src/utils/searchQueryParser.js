const MONTHS = new Map([
  ['jan', 1], ['january', 1],
  ['feb', 2], ['february', 2],
  ['mar', 3], ['march', 3],
  ['apr', 4], ['april', 4],
  ['may', 5],
  ['jun', 6], ['june', 6],
  ['jul', 7], ['july', 7],
  ['aug', 8], ['august', 8],
  ['sep', 9], ['sept', 9], ['september', 9],
  ['oct', 10], ['october', 10],
  ['nov', 11], ['november', 11],
  ['dec', 12], ['december', 12],
]);

/**
 * Parse a search bar query into either a date filter ({ year, month, day })
 * or a filename search ({ search }).
 *
 * Supported date formats:
 * - "2026" -> { year: 2026, month: null, day: null }
 * - "december" / "dec" -> { year: currentYear, month: 12, day: null }
 * - "3 december" / "december 3" -> { year: currentYear, month: 12, day: 3 }
 * - "december 2026" / "2026 december" -> { year: 2026, month: 12, day: null }
 * - "3 december 2026" / "december 3 2026" -> { year: 2026, month: 12, day: 3 }
 *
 * @param {string} rawQuery
 * @param {number} [currentYear]
 * @returns {{ search: string | null, year: number | null, month: number | null, day: number | null }}
 */
export function parseSearchQuery(rawQuery, currentYear = new Date().getFullYear()) {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) {
    return { search: null, year: null, month: null, day: null };
  }

  const tokens = trimmed.toLowerCase().replace(/,/g, ' ').split(/\s+/).filter(Boolean);
  if (tokens.length >= 1 && tokens.length <= 3) {
    let year = null;
    let month = null;
    let day = null;
    let valid = true;

    for (const token of tokens) {
      if (MONTHS.has(token) && month === null) {
        month = MONTHS.get(token);
      } else if (/^\d{4}$/.test(token) && year === null) {
        const y = Number(token);
        if (y >= 1970 && y <= 2100) {
          year = y;
        } else {
          valid = false;
        }
      } else if (/^\d{1,2}$/.test(token) && day === null) {
        const d = Number(token);
        if (d >= 1 && d <= 31) {
          day = d;
        } else {
          valid = false;
        }
      } else {
        valid = false;
      }
    }

    if (valid && (year !== null || month !== null)) {
      return {
        search: null,
        year: year ?? currentYear,
        month,
        day: month !== null ? day : null,
      };
    }
  }

  return { search: trimmed, year: null, month: null, day: null };
}
