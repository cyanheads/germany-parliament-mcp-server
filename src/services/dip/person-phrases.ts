/**
 * @fileoverview Surname-first DIP queries in order of preference.
 * @module services/dip/person-phrases
 */
import { normalizeDipPersonName } from './dip-query.js';

const prefixes = new Set([
  'von',
  'van',
  'vom',
  'de',
  'der',
  'dos',
  'zu',
  'und',
  'graf',
  'gräfin',
  'graefin',
  'fürst',
  'fuerst',
  'freiherr',
  'freifrau',
  'freiin',
  'baron',
  'baronin',
  'prinz',
  'prinzessin',
]);

// An honorary degree can include the awarding institution. Keep its parts together.
const degree = /^(?:prof|dr(?:\.?[-‑–]ing)?|ph\.?d)\.?(?: h\.? ?c\.?(?: \([^()]+\))?)? /iu;

/** Preserve the last surname word even when a title precedes it (Dr. Graf, Dagmar). */
export function personPhrases(raw: string, maxProbes: number) {
  const literal = normalizeDipPersonName(raw);
  const comma = raw.indexOf(',');
  const surname = comma < 0 ? literal : normalizeDipPersonName(raw.slice(0, comma));
  const phrases = [literal];
  let start = 0;
  while (phrases.length < maxProbes) {
    const title = degree.exec(surname.slice(start));
    if (title) start += title[0].length;
    else {
      const end = surname.indexOf(' ', start);
      if (end < 0 || !prefixes.has(surname.slice(start, end).toLowerCase())) break;
      start = end + 1;
    }
    phrases.push(literal.slice(start));
  }
  return phrases;
}
