/** Tool contract for unnumbered title pages of parliamentary papers. */

import { z } from '@cyanheads/mcp-ts-core';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, expect, it } from 'vitest';
import { getDocument } from '@/mcp-server/tools/definitions/get-document.tool.js';
import { disposePrintedPages } from '@/services/pdf/read-printed-pages.js';
import { btPaperSecondPage, btPaperTitlePage } from '../helpers/bt-paper.js';
import { date, expectJsonParity, text, updatedAt, useDip } from '../helpers/dip.js';
import { pdfResponse, syntheticPdf } from '../helpers/synthetic-pdf.js';

const fetchDip = useDip();
afterEach(disposePrintedPages);
const pdfUrl = 'https://dserver.bundestag.de/btd/20/068/2006875.pdf';
const paper = {
  id: '267686',
  titel: 'Gesetzentwurf',
  dokumentart: 'Drucksache',
  dokumentnummer: '20/6875',
  herausgeber: 'BT',
  datum: date,
  aktualisiert: updatedAt,
  wahlperiode: 20,
  fundstelle: { pdf_url: pdfUrl },
};
const input = { kind: 'paper', documentId: paper.id, startPage: 1, endPage: 2 } as const;

it('carries a capped title-page range through continuation and past the final offset', async () => {
  fetchDip.mockImplementation(async (request) =>
    String(request) === pdfUrl
      ? pdfResponse(syntheticPdf([btPaperTitlePage, btPaperSecondPage]))
      : Response.json(paper),
  );
  const first = await runToolContract(getDocument, { ...input, limitChars: 1 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    textStatus: 'available',
    nextOffsetChars: 1,
    pages: [{ printedPage: 1, physicalPage: 1, text: 'D' }],
  });
  const { textRevision, totalLengthChars } = z
    .object({ textRevision: z.string(), totalLengthChars: z.number() })
    .parse(first.structuredContent);
  expect(totalLengthChars).toBeGreaterThan(1);
  const second = await runToolContract(getDocument, { ...input, offsetChars: 1, textRevision });
  expectJsonParity(second);
  expect(second.structuredContent).toMatchObject({
    pages: [
      { printedPage: 1, physicalPage: 1, text: expect.stringContaining('Gesetzentwurf') },
      { printedPage: 2, physicalPage: 2, text: expect.stringContaining('Begruendung') },
    ],
    endOffsetChars: totalLengthChars,
    textRevision,
  });
  const end = await runToolContract(getDocument, {
    ...input,
    offsetChars: totalLengthChars,
    textRevision,
  });
  expectJsonParity(end);
  expect(end.structuredContent).toMatchObject({ textStatus: 'available', pages: [] });
  const pastEnd = await runToolContract(getDocument, {
    ...input,
    offsetChars: totalLengthChars + 1,
    textRevision,
  });
  expect(pastEnd.isError).toBe(true);
  expect(pastEnd.structuredContent).toMatchObject({
    error: { data: { reason: 'invalid_offset' } },
  });
  expect(text(pastEnd)).toContain('offsetChars 0');
  expect(fetchDip.mock.calls.filter(([request]) => String(request) === pdfUrl)).toHaveLength(1);
});

it('returns a single Bundestag title without a numbered back page', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(pdfResponse(syntheticPdf([btPaperTitlePage])));
  const result = await runToolContract(getDocument, { ...input, endPage: 1 });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    textStatus: 'available',
    pages: [{ printedPage: 1, physicalPage: 1, text: expect.stringContaining('Gesetzentwurf') }],
  });
});

it('returns a Bundesrat title and its numbered continuation', async () => {
  fetchDip
    .mockResolvedValueOnce(
      Response.json({
        ...paper,
        herausgeber: 'BR',
        dokumentnummer: '92/1/24',
        fundstelle: { pdf_url: 'https://dserver.bundestag.de/brd/2024/0092-1-24.pdf' },
      }),
    )
    .mockResolvedValueOnce(
      pdfResponse(
        syntheticPdf([
          [{ text: 'Bundesrat Drucksache 92/1/24', x: 65, y: 746 }, 'Empfehlungen'],
          [{ text: 'Empfehlungen, 92/1/24 - 2 -', x: 65, y: 746 }, 'Begruendung'],
        ]),
      ),
    );
  const result = await runToolContract(getDocument, input);
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    textStatus: 'available',
    pages: [
      { printedPage: 1, physicalPage: 1, text: expect.stringContaining('Empfehlungen') },
      { printedPage: 2, physicalPage: 2, text: expect.stringContaining('Begruendung') },
    ],
  });
});

it('keeps the official citation and recovery for an unavailable title page', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(pdfResponse(syntheticPdf([['Unidentified cover'], btPaperSecondPage])));
  const result = await runToolContract(getDocument, input);
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    found: true,
    textStatus: 'unavailable',
    textUnavailableReason: 'printed_pages_unmapped',
    document: { citation: { pdfUrl } },
    guidance: expect.stringContaining('Missing or repeated printed page numbers'),
  });
});
