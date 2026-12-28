/**
 * @fileoverview Unicode slicing and revision hashing for DIP, XML speech and printed-page text.
 * @module mcp-server/tools/document-text-window
 */

import { z } from '@cyanheads/mcp-ts-core';

export const printedPageRangeSchema = z.object({
  startPage: z.number().int().positive().describe('First requested printed page, inclusive.'),
  endPage: z.number().int().positive().describe('Last requested printed page, inclusive.'),
});

export const printedTextPageSchema = z.object({
  printedPage: z
    .number()
    .int()
    .positive()
    .describe('Page number printed in the official document.'),
  physicalPage: z.number().int().positive().describe('One-based PDF page index.'),
  text: z.string().describe('Extracted text intersecting the requested Unicode interval.'),
  offsetChars: z.number().int().nonnegative().describe('Start offset within the selected range.'),
  endOffsetChars: z
    .number()
    .int()
    .nonnegative()
    .describe('Exclusive end offset within the selected range.'),
});

type PrintedText = Pick<
  z.infer<typeof printedTextPageSchema>,
  'printedPage' | 'physicalPage' | 'text'
>;

function searchPoint(point: string) {
  if (/\s/u.test(point)) return ' ';
  if ('–—‑−'.includes(point)) return '-';
  if ('“”„'.includes(point)) return '"';
  if ('‘’‚'.includes(point)) return "'";
  return point;
}

function findTextOffsets(text: string, phrase: string, start: number) {
  const needle: string[] = [];
  for (const point of phrase) {
    const token = searchPoint(point);
    if (token !== ' ' || needle.at(-1) !== ' ') needle.push(token);
  }

  // Delegate simple Unicode folding to /iu, without expanding letters such as ß.
  const patterns = new Map<string, RegExp>();
  function matches(index: number, token: string) {
    const expected = needle[index];
    if (expected === token) return true;
    if (expected === undefined || !/\p{Cased}/u.test(expected)) return false;
    let pattern = patterns.get(expected);
    if (!pattern) {
      pattern = new RegExp(RegExp.escape(expected), 'iu');
      patterns.set(expected, pattern);
    }
    return pattern.test(token);
  }

  // KMP retains overlapping matches and scans the source once, even for repeated prefixes.
  const prefix = new Uint32Array(needle.length);
  function advance(length: number, token: string) {
    while (!matches(length, token)) {
      if (!length) return 0;
      length = prefix[length - 1] ?? 0;
    }
    return length + 1;
  }
  let length = 0;
  for (const [index, token] of needle.entries()) {
    if (index === 0) continue;
    length = advance(length, token);
    prefix[index] = length;
  }

  // Only the last needle-length source offsets can still start a match.
  const offsets = new Uint32Array(needle.length);
  let matchOffset: number | null = null;
  let offset = -1;
  let position = 0;
  let space = false;
  length = 0;
  for (const point of text) {
    if (++offset < start) continue;
    const token = searchPoint(point);
    if (space && token === ' ') continue;
    space = token === ' ';
    offsets[position] = offset;
    position = (position + 1) % needle.length;
    length = advance(length, token);
    if (length !== needle.length) continue;
    const hit = offsets[position] ?? 0;
    if (matchOffset !== null) return { matchOffset, nextMatchOffset: hit };
    matchOffset = hit;
    // A leading whitespace run can supply several overlapping starts.
    if (needle[0] === ' ' && (offsets[(position + 1) % needle.length] ?? 0) > hit + 1)
      return { matchOffset, nextMatchOffset: hit + 1 };
    length = prefix[length - 1] ?? 0;
  }
  return { matchOffset, nextMatchOffset: null };
}

/** Compute one code point window over the chosen text source, with global offsets. */
export async function documentTextWindow(
  source: { text: string; textSource?: 'xml' } | { pages: readonly PrintedText[] },
  offsetChars: number,
  limitChars: number,
  find?: string,
) {
  const revisionInput =
    'text' in source
      ? JSON.stringify([source.textSource ?? 'dip', source.text])
      : JSON.stringify([
          'pdf',
          source.pages.map(({ printedPage, physicalPage, text }) => [
            printedPage,
            physicalPage,
            text,
          ]),
        ]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(revisionInput));
  const textRevision = Buffer.from(digest).toString('hex');
  const matches =
    find === undefined
      ? undefined
      : findTextOffsets(
          'text' in source ? source.text : source.pages.map(({ text }) => text).join(''),
          find,
          offsetChars,
        );
  const windowStart = matches ? (matches.matchOffset ?? Infinity) : offsetChars;
  const maxEnd = windowStart + limitChars;
  let totalLengthChars = 0;
  function intersect(text: string) {
    const points = Array.from(text);
    const start = totalLengthChars;
    totalLengthChars += points.length;
    const first = Math.max(windowStart, start);
    const end = Math.min(totalLengthChars, maxEnd);
    return first < end
      ? {
          text: points.slice(first - start, end - start).join(''),
          offsetChars: first,
          endOffsetChars: end,
        }
      : undefined;
  }
  const sliced =
    'text' in source
      ? { text: intersect(source.text)?.text ?? '' }
      : {
          pages: source.pages.flatMap(({ text, printedPage, physicalPage }) => {
            const chunk = intersect(text);
            return chunk ? [{ printedPage, physicalPage, ...chunk }] : [];
          }),
        };
  const endOffsetChars = Math.min(totalLengthChars, maxEnd);
  return {
    ...sliced,
    ...matches,
    textRevision,
    offsetChars: Math.min(windowStart, totalLengthChars),
    endOffsetChars,
    totalLengthChars,
    ...(endOffsetChars < totalLengthChars && { nextOffsetChars: endOffsetChars }),
  };
}
