/**
 * @fileoverview Unicode slicing and revision hashing for DIP and printed-page text.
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

function codePointLength(text: string): number {
  let length = 0;
  for (const _point of text) length += 1;
  return length;
}

function findTextOffsets(text: string, phrase: string, start: number) {
  let startIndex = 0;
  let points = 0;
  for (const point of text) {
    if (points === start) break;
    startIndex += point.length;
    points += 1;
  }
  const pattern = new RegExp(RegExp.escape(phrase), 'giu');
  pattern.lastIndex = startIndex;
  const first = pattern.exec(text);
  if (!first) return { matchOffset: null, nextMatchOffset: null };

  // Advance one code point from the start to include overlapping matches.
  for (const point of first[0]) {
    pattern.lastIndex = first.index + point.length;
    break;
  }
  const next = pattern.exec(text);
  const matchOffset = start + codePointLength(text.slice(startIndex, first.index));
  const nextMatchOffset = next
    ? matchOffset + codePointLength(text.slice(first.index, next.index))
    : null;
  return { matchOffset, nextMatchOffset };
}

/** Compute one code point window over the chosen text source, with global offsets. */
export async function documentTextWindow(
  source: { text: string } | { pages: readonly PrintedText[] },
  offsetChars: number,
  limitChars: number,
  find?: string,
) {
  const revisionInput =
    'text' in source
      ? JSON.stringify(['dip', source.text])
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
