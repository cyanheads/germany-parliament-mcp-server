/** Tests for document selector recovery, published designations, and direct paper pages. */

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, expect, it } from 'vitest';
import { getDocument } from '@/mcp-server/tools/definitions/get-document.tool.js';
import { getProceeding } from '@/mcp-server/tools/definitions/get-proceeding.tool.js';
import { searchDocuments } from '@/mcp-server/tools/definitions/search-documents.tool.js';
import { disposePrintedPages } from '@/services/pdf/read-printed-pages.js';
import { date, expectJsonParity, page, text, updatedAt, useDip } from '../helpers/dip.js';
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
const input = { kind: 'paper', documentId: paper.id } as const;

function expectRecovery(
  result: Awaited<ReturnType<typeof runToolContract>>,
  reason: string,
  hint: string,
) {
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toMatchObject({
    error: {
      code: JsonRpcErrorCode.InvalidParams,
      data: { reason, recovery: { hint: expect.stringContaining(hint) } },
    },
  });
  expect(text(result)).toContain(hint);
}

it('characterizes blank optional IDs and spaced, zero-padded decimal IDs', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: 'DIP text' }));
  const result = await runToolContract(getDocument, {
    ...input,
    documentId: ' 00267686 ',
    positionId: ' ',
  });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    effectiveFilters: { documentId: '267686' },
    textSource: 'dip',
    text: 'DIP text',
  });
  expect(
    getDocument.output.parse(result.structuredContent).effectiveFilters.positionId,
  ).toBeUndefined();
});

it('characterizes recovery for a malformed document ID', async () => {
  const result = await runToolContract(getDocument, { ...input, documentId: '000' });
  expectRecovery(result, 'invalid_reference', 'bundestag_list_reference');
  expect(fetchDip).not.toHaveBeenCalled();
});

it.each([
  [{ mode: 'proceedings', offsetChars: 0 }, 'mode: "text"'],
  [{ mode: 'proceedings', startPage: 40 }, 'mode: "text"'],
  [{ limit: 1 }, 'mode: "proceedings"'],
  [{ endPage: 8 }, 'startPage'],
  [{ startPage: 8, endPage: 7 }, 'endPage'],
  [{ positionId: '303', startPage: 7 }, 'positionId'],
] as const)(
  'recovers from a conflicting selection before DIP lookup (%j)',
  async (selector, hint) => {
    const result = await runToolContract(getDocument, { ...input, ...selector });
    expectRecovery(result, 'invalid_selector', hint);
    expect(text(result)).not.toContain('bundestag_list_reference');
    expect(fetchDip).not.toHaveBeenCalled();
  },
);

it('advertises decimal patterns aligned with accepted required and optional IDs', () => {
  const documentFields = z.toJSONSchema(getDocument.input, { io: 'input' }).properties;
  const proceedingFields = z.toJSONSchema(getProceeding.input, { io: 'input' }).properties;
  for (const [field, optional] of [
    [documentFields?.documentId, true],
    [documentFields?.positionId, true],
    [proceedingFields?.proceedingId, false],
  ] as const) {
    const { pattern } = z.object({ pattern: z.string() }).parse(field);
    const id = new RegExp(pattern);
    expect(id.test(' 00101 ')).toBe(true);
    expect(id.test('001x')).toBe(false);
    expect(id.test('000')).toBe(false);
    expect(id.test(' ')).toBe(optional);
  }
});

it.each([
  ['BT-Drucksache 20/6875', undefined, 'BT'],
  ['Drucksache 20/6875', 'BT', 'BT'],
  ['Drucksache 20/6875', undefined, null],
] as const)(
  'normalizes %s for search with chamber %s',
  async (documentNumber, chamber, publisher) => {
    fetchDip
      .mockResolvedValueOnce(page([paper], 'end', 1))
      .mockResolvedValueOnce(page([], 'end', 1));
    const result = await runToolContract(searchDocuments, {
      kind: 'paper',
      documentNumber,
      ...(chamber && { chamber }),
    });
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({ items: [{ id: paper.id }] });
    const query = fetchDip.mock.calls[0]?.[0].searchParams;
    expect(query?.get('f.dokumentnummer')).toBe('20/6875');
    expect(query?.get('f.zuordnung')).toBe(publisher);
  },
);

it.each([
  ['BT-Drucksache 20/6875', 'BR'],
  ['Drucksache 20/6875', undefined],
] as const)(
  'rejects an unresolved paper designation in direct lookup (%s, %s)',
  async (documentNumber, chamber) => {
    const result = await runToolContract(getDocument, {
      kind: 'paper',
      documentNumber,
      ...(chamber && { chamber }),
    });
    expectRecovery(result, 'invalid_reference', 'bundestag_list_reference');
    expect(fetchDip).not.toHaveBeenCalled();
  },
);

it('maps and resumes direct paper pages by printed label', async () => {
  const pdf = syntheticPdf([['Cover'], ['A🗳B'], ['CD']], {
    labels: { index: 1, firstPrinted: 40 },
  });
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(pdfResponse(pdf))
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json(paper));
  const selection = { ...input, startPage: 40, endPage: 41 };
  const first = await runToolContract(getDocument, { ...selection, offsetChars: 1, limitChars: 2 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    textSource: 'pdf',
    textStatus: 'available',
    printedPageRange: { startPage: 40, endPage: 41 },
    pages: [{ printedPage: 40, physicalPage: 2, text: '🗳B' }],
    nextOffsetChars: 3,
    textRevision: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  const { textRevision } = getDocument.output.parse(first.structuredContent);
  const next = await runToolContract(getDocument, {
    ...selection,
    offsetChars: 3,
    ...(textRevision && { textRevision }),
  });
  expectJsonParity(next);
  expect(next.structuredContent).toMatchObject({
    textRevision,
    pages: [{ printedPage: 41, physicalPage: 3, text: 'CD' }],
    endOffsetChars: 5,
  });
  expect(next.structuredContent).not.toHaveProperty('nextOffsetChars');
  expectRecovery(
    await runToolContract(getDocument, { ...selection, offsetChars: 6 }),
    'invalid_offset',
    'offsetChars 0',
  );
  expect(
    fetchDip.mock.calls.filter(([url]) => new URL(url).hostname === 'dserver.bundestag.de'),
  ).toHaveLength(1);
});

it('reports a missing direct paper without fetching a PDF', async () => {
  fetchDip.mockResolvedValueOnce(new Response(null, { status: 404 }));
  const result = await runToolContract(getDocument, { ...input, startPage: 40 });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({ found: false });
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

it('defaults the paper end page and keeps ambiguous running headers unmapped', async () => {
  const brPdf = 'https://dserver.bundestag.de/brd/2023/0170-23.pdf';
  const heading = { text: 'Drucksache 170/23 - 2 -', x: 72, y: 746 };
  fetchDip
    .mockResolvedValueOnce(
      Response.json({
        ...paper,
        id: '267146',
        dokumentnummer: '170/23',
        herausgeber: 'BR',
        fundstelle: { pdf_url: brPdf },
      }),
    )
    .mockResolvedValueOnce(
      pdfResponse(syntheticPdf([[heading, 'First'], ['Front matter'], [heading, 'Restart']])),
    );
  const result = await runToolContract(getDocument, {
    kind: 'paper',
    documentId: '267146',
    startPage: 2,
  });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    textStatus: 'unavailable',
    textUnavailableReason: 'printed_pages_unmapped',
    printedPageRange: { startPage: 2, endPage: 2 },
    document: { citation: { pdfUrl: brPdf } },
    guidance: expect.stringContaining('repeated'),
  });
});
