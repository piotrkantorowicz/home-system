import { formatDayLong, formatMonthName, toDate, type Lang } from './format';

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

/** "gru", "grudzień" and "grudnia" are all 12: a name may be cut to three letters or more. */
function monthNumber(name: string, lang: Lang): string | undefined {
  if (name.length < 3) return undefined;
  return MONTHS.find((month) => {
    const first = `2026-${month}-01`;
    // The name after a day differs from the name alone in Polish.
    const afterDay = formatDayLong(first, lang, { weekday: false }).replace(/^\d+\s*/, '');
    return [formatMonthName(first, lang), afterDay].some((n) => n.toLowerCase().startsWith(name));
  });
}

/**
 * The ISO date a person typed, or `null` when it is not a whole, real date. Takes the way the app
 * writes dates ("22 Dec 2026"), numbers with the day first ("22.12.2026", "22/12/2026") and ISO.
 */
export function parseTypedDate(text: string, lang: Lang): string | null {
  const typed = text.trim().toLowerCase();
  let iso: string | null = null;

  const numbers = /^(\d{1,2})[\s./-]+(\d{1,2})[\s./-]+(\d{4})$/.exec(typed);
  const named = /^(\d{1,2})[\s.]*(\p{L}+)[\s.]*(\d{4})$/u.exec(typed);
  if (/^\d{4}-\d{2}-\d{2}$/.test(typed)) {
    iso = typed;
  } else if (numbers) {
    const [, day = '', month = '', year = ''] = numbers;
    iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  } else if (named) {
    const [, day = '', name = '', year = ''] = named;
    const month = monthNumber(name, lang);
    if (month) iso = `${year}-${month}-${day.padStart(2, '0')}`;
  }

  return iso !== null && toDate(iso) ? iso : null;
}
