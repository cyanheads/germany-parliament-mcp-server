/** Tests for document selector recovery, published designations, and direct paper pages. */

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, expect, it } from 'vitest';
import { getDocument } from '@/mcp-server/tools/definitions/get-document.tool.js';
import { getProceeding } from '@/mcp-server/tools/definitions/get-proceeding.tool.js';
import { searchDocuments } from '@/mcp-server/tools/definitions/search-documents.tool.js';
import { documentReference } from '@/mcp-server/tools/document-reference.js';
import { disposePrintedPages } from '@/services/pdf/read-printed-pages.js';
import {
  date,
  expectJsonParity,
  page,
  runToolContract,
  text,
  updatedAt,
  useDip,
} from '../helpers/dip.js';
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

it.each([
  ['protocol', 'BT-PlPr. 8/146', 'BT', '8/146', '08/146'],
  ['paper', '1/1', 'BT', '1/1', '01/1'],
  ['paper', 'BT–Drs. 7 / 5951 (neu)', 'BT', '7/5951', '07/5951'],
  ['paper', '9/2441', 'BT', '9/2441', '09/2441'],
  ['paper', 'BR-Drs. zu 530 / 94', 'BR', 'zu530/94', 'zu530/94'],
  ['paper', 'BR-Drs. 222/94 (neu)', 'BR', '222/94(neu)', '222/94(neu)'],
  ['paper', 'BR-Drs. 367/23 (Beschluss)', 'BR', '367/23(B)', '367/23(B)', '367/23 (Beschluss)'],
  ['paper', '80/94 (B)', 'BR', '80/94(B)', '80/94 (Beschluss)', '80/94 (Beschluss)'],
  [
    'paper',
    '803/93 (beschluss) (2)',
    'BR',
    '803/93(B)(2)',
    '803/93 (Beschluss)(2)',
    '803/93 (Beschluss)(2)',
  ],
  [
    'paper',
    'zu (3) Drucksache 6 / 17 (Beschluss) (2)',
    'BR',
    'zu6/17(B)(2)(3)',
    'zu6/17(B)(2)(3)',
    'zu6/17 (Beschluss)(2)(3)',
  ],
  [
    'paper',
    'BR-Drs. ZU (2) 105/26 (b)',
    'BR',
    'ZU105/26(b)(2)',
    'zu105/26(B)(2)',
    'ZU105/26 (Beschluss)(2)',
  ],
  [
    'paper',
    'BR-Drs. 623/24 (Beschluss) (neu)',
    'BR',
    '623/24(B)(neu)',
    '623/24(B)(neu)',
    '623/24 (Beschluss)(neu)',
  ],
  ['protocol', 'BT-PlPr. 20/120, S. 14873C', 'BT', '20/120', '20/120'],
] as const)('resolves %s %s in search and lookup', async (...args) => {
  const [kind, documentNumber, chamber, normalized, native, alias] = args;
  const record = {
    ...paper,
    dokumentart: kind === 'paper' ? 'Drucksache' : 'Plenarprotokoll',
    herausgeber: chamber,
    dokumentnummer: native,
  };
  const request = { kind, documentNumber, ...(!/^(BT|BR)/.test(documentNumber) && { chamber }) };
  fetchDip.mockImplementation(async (url) => {
    if (url.pathname.endsWith('/vorgang')) return page([], 'empty', 0);
    if (url.pathname.endsWith(paper.id)) return Response.json({ ...record, text: 'Text' });
    return page(url.searchParams.get('cursor') === 'end' ? [] : [record], 'end', 1);
  });
  const effectiveFilters = { kind, chamber, documentNumber: normalized };
  const search = await runToolContract(searchDocuments, request);
  expectJsonParity(search);
  expect(search.structuredContent).toMatchObject({ items: [{ documentNumber: native }] });
  expect(search.structuredContent).toHaveProperty('effectiveFilters', effectiveFilters);
  for (const mode of ['proceedings', 'text'] as const) {
    if (mode === 'text' && documentNumber.includes(',')) continue;
    const result = await runToolContract(getDocument, { ...request, mode });
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      found: true,
      document: { documentNumber: native },
    });
    expect(result.structuredContent).toHaveProperty('effectiveFilters', effectiveFilters);
  }
  for (const [url] of fetchDip.mock.calls)
    if (/\/(drucksache|plenarprotokoll)$/.test(url.pathname))
      expect(url.searchParams.getAll('f.dokumentnummer')).toEqual(
        alias ? [normalized, alias] : [normalized],
      );
});

it('uses the cited page for text and resumes with the equivalent explicit page', async () => {
  const pdf = syntheticPdf([['Cover'], ['ABCD']], { labels: { index: 1, firstPrinted: 40 } });
  fetchDip.mockImplementation(async (url) => {
    if (new URL(url).hostname === 'dserver.bundestag.de') return pdfResponse(pdf);
    return page(url.searchParams.get('cursor') === 'end' ? [] : [paper], 'end', 1);
  });
  const request = { kind: 'paper', documentNumber: 'BT-Drs. 20 / 6875 (neu), S. 40 B' } as const;
  const first = await runToolContract(getDocument, { ...request, limitChars: 2 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    textSource: 'pdf',
    pages: [{ printedPage: 40, text: 'AB' }],
    nextOffsetChars: 2,
    effectiveFilters: { documentNumber: '20/6875', startPage: 40, endPage: 40 },
  });
  const { textRevision } = getDocument.output.parse(first.structuredContent);
  const next = await runToolContract(getDocument, {
    ...request,
    startPage: 40,
    offsetChars: 2,
    textRevision,
  });
  expectJsonParity(next);
  expect(next.structuredContent).toMatchObject({
    textRevision,
    pages: [{ printedPage: 40, text: 'CD' }],
  });
});

it.each([
  ['BT-Drs. 20/6875, S. 40', { startPage: 41 }, 'invalid_reference'],
  ['BT-Drs. 20/6875, S. 40', { endPage: 41 }, 'invalid_selector'],
  ['BT-Drs. 20/6875, S. 40', { startPage: 40, positionId: '303' }, 'invalid_selector'],
  ['BT-Drs. 20/6875, S. 0', {}, 'invalid_reference'],
  ['BT-Drs. 20/6875, S. 9007199254740992', {}, 'invalid_reference'],
  ['BT-Drs., S. 40', {}, 'invalid_reference'],
  ['BT-Drs. (neu)', {}, 'invalid_reference'],
] as const)(
  'rejects invalid page selections before HTTP (%s %j)',
  async (documentNumber, options, reason) => {
    const result = await runToolContract(getDocument, {
      kind: 'paper',
      documentNumber,
      ...options,
    });
    expectRecovery(
      result,
      reason,
      reason === 'invalid_selector' ? 'startPage' : 'bundestag_list_reference',
    );
    expect(fetchDip).not.toHaveBeenCalled();
  },
);

it.each([
  ['BR', '08/94', '8/94'],
  ['BT', '008/94', '08/94'],
  ['BT', '8/094', '08/94'],
  ['BR', '530/94', 'zu530/94'],
  ['BR', '803/93(B)', '803/93 (Beschluss)(2)'],
  ['BR', 'zu0105/26(B)(2)', 'zu105/26(B)(2)'],
] as const)('keeps %s %s distinct from %s', async (chamber, documentNumber, other) => {
  fetchDip
    .mockResolvedValueOnce(
      page([{ ...paper, herausgeber: chamber, dokumentnummer: other }], 'one', 1),
    )
    .mockResolvedValueOnce(page([], 'one', 1));
  const result = await runToolContract(getDocument, { kind: 'paper', chamber, documentNumber });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({ found: false, guidance: expect.any(String) });
});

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
  [{ mode: 'proceedings', find: 'Anlage' }, 'mode: "text"'],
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
    fetchDip.mockResolvedValueOnce(page([paper], 'end', 1));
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

it.each([
  ['paper', 'Drs 20/6875', 'BT', 'BT', '20/6875', '/api/v1/drucksache'],
  ['paper', 'BT-Drs.20/6875', undefined, 'BT', '20/6875', '/api/v1/drucksache'],
  ['paper', 'BT Drs. 20/6875', undefined, 'BT', '20/6875', '/api/v1/drucksache'],
  ['paper', 'BT–Drs. 20/6875', undefined, 'BT', '20/6875', '/api/v1/drucksache'],
  ['paper', 'BR-Drs. 367/23 (B)', undefined, 'BR', '367/23(B)', '/api/v1/drucksache'],
  ['paper', '608/26 (neu)', 'BR', 'BR', '608/26(neu)', '/api/v1/drucksache'],
  ['paper', 'Drs.20/6875', 'BT', 'BT', '20/6875', '/api/v1/drucksache'],
  ['protocol', 'BT-PlPr.20/120', undefined, 'BT', '20/120', '/api/v1/plenarprotokoll'],
  ['paper', 'Drs. 20/6875', 'BT', 'BT', '20/6875', '/api/v1/drucksache'],
  ['paper', 'Drs. 20/6875', undefined, undefined, '20/6875', '/api/v1/drucksache'],
  ['protocol', 'Plenarprotokoll 20/120', 'BT', 'BT', '20/120', '/api/v1/plenarprotokoll'],
  ['protocol', 'Plenarprotokoll 20/120', undefined, undefined, '20/120', '/api/v1/plenarprotokoll'],
  ['protocol', 'bt - Plenarprotokoll 20/120', undefined, 'BT', '20/120', '/api/v1/plenarprotokoll'],
  ['protocol', 'PlPr. 20/120', 'BT', 'BT', '20/120', '/api/v1/plenarprotokoll'],
  ['protocol', 'PlPr. 20/120', undefined, undefined, '20/120', '/api/v1/plenarprotokoll'],
  [
    'protocol',
    'BR-Plenarprotokoll zu 1050 (A)',
    undefined,
    'BR',
    'zu 1050 (A)',
    '/api/v1/plenarprotokoll',
  ],
] as const)(
  'normalizes %s designation %s consistently in both tools (chamber %s)',
  async (kind, documentNumber, chamber, publisher, number, route) => {
    const record = {
      ...paper,
      dokumentart: kind === 'paper' ? 'Drucksache' : 'Plenarprotokoll',
      dokumentnummer: number,
      herausgeber: publisher ?? 'BT',
    };
    const request = { kind, documentNumber, ...(chamber && { chamber }) };
    fetchDip.mockResolvedValueOnce(page([record], 'end', 1));
    const search = await runToolContract(searchDocuments, request);
    expectJsonParity(search);
    expect(search.structuredContent).toMatchObject({
      effectiveFilters: { documentNumber: number },
      items: [{ id: record.id, documentNumber: number, publisher: record.herausgeber }],
    });
    const assertQuery = (query: URL | undefined) => {
      expect(query?.pathname).toBe(route);
      expect(query?.searchParams.get('f.dokumentnummer')).toBe(number);
      expect(query?.searchParams.get('f.zuordnung')).toBe(publisher ?? null);
    };
    assertQuery(fetchDip.mock.calls[0]?.[0]);
    if (!publisher) {
      expectRecovery(
        await runToolContract(getDocument, request),
        'invalid_reference',
        'bundestag_list_reference',
      );
      expect(fetchDip).toHaveBeenCalledTimes(1);
      return;
    }
    fetchDip
      .mockResolvedValueOnce(page([record], 'end', 1))
      .mockResolvedValueOnce(page([], 'end', 1))
      .mockResolvedValueOnce(Response.json({ ...record, text: 'DIP text' }));
    const lookup = await runToolContract(getDocument, request);
    expectJsonParity(lookup);
    expect(lookup.structuredContent).toMatchObject({
      found: true,
      effectiveFilters: { chamber: publisher, documentNumber: number },
      document: { id: record.id },
      text: 'DIP text',
    });
    assertQuery(fetchDip.mock.calls[1]?.[0]);
  },
);

it.each([
  ['367/23(b)', '367/23(B)'],
  ['ZU702/26', 'zu702/26'],
] as const)('resolves %s to the published spelling %s', async (number, published) => {
  const record = { ...paper, dokumentnummer: published, herausgeber: 'BR' };
  fetchDip
    .mockResolvedValueOnce(page([record], 'end', 1))
    .mockResolvedValueOnce(page([], 'end', 1))
    .mockResolvedValueOnce(Response.json({ ...record, text: 'DIP text' }));
  const result = await runToolContract(getDocument, {
    kind: 'paper',
    documentNumber: `BR-Drs. ${number}`,
  });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    found: true,
    effectiveFilters: { chamber: 'BR', documentNumber: number },
    document: { documentNumber: published, citation: { designation: `BR-Drs. ${published}` } },
  });
  expect(fetchDip.mock.calls[0]?.[0].searchParams.get('f.dokumentnummer')).toBe(number);
});

it('reports distinct case-only matches across upstream pages as ambiguous', async () => {
  const record = { ...paper, dokumentnummer: '367/23(B)', herausgeber: 'BR' };
  fetchDip
    .mockResolvedValueOnce(page([record], 'more', 2))
    .mockResolvedValueOnce(
      page([{ ...record, id: '269991', dokumentnummer: '367/23(b)' }], 'more', 2),
    )
    .mockResolvedValueOnce(
      Response.json({ ...record, id: '269991', dokumentnummer: '367/23(b)', text: 'DIP text' }),
    );
  const result = await runToolContract(getDocument, {
    kind: 'paper',
    documentNumber: 'BR-Drs. 367/23(b)',
  });
  expectRecovery(result, 'ambiguous_document', 'bundestag_search_documents');
  expect(result.structuredContent).toMatchObject({
    error: { data: { candidates: [{ documentId: paper.id }, { documentId: '269991' }] } },
  });
  expect(text(result)).toContain(paper.id);
  expect(text(result)).toContain('269991');
});

it.each(['-', '–', '—', '‑', '−', ' '])(
  'accepts chamber separator %s without changing number identity',
  (separator) => {
    expect(documentReference('protocol', undefined, `BT${separator}PlPr.20/120`)).toEqual({
      chamber: 'BT',
      documentNumber: '20/120',
    });
    expect(
      documentReference('paper', undefined, `BR${separator}Drucksache ZU0105/26 (b) (2)`),
    ).toEqual({
      chamber: 'BR',
      documentNumber: 'ZU0105/26(b)(2)',
    });
  },
);

it('keeps surrounding spaces in a literal phrase', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: 'Anlage! Anlage here' }));
  const result = await runToolContract(getDocument, { ...input, find: ' Anlage ' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({ matchOffset: 7, text: ' Anlage here' });
});

it('browses papers when the optional number is blank', async () => {
  fetchDip.mockResolvedValueOnce(page([paper], 'end', 1));
  const result = await runToolContract(searchDocuments, { kind: 'paper', documentNumber: '  ' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({ items: [{ id: paper.id }] });
  expect(fetchDip.mock.calls[0]?.[0].searchParams.has('f.dokumentnummer')).toBe(false);
});

it.each(['', ' \t '])('treats find %j as omitted in both modes', async (find) => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: 'DIP text' }))
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(page([], 'end', 0));
  const read = await runToolContract(getDocument, { ...input, find });
  expectJsonParity(read);
  expect(read.structuredContent).toMatchObject({ text: 'DIP text', offsetChars: 0 });
  expect(read.structuredContent).not.toHaveProperty('matchOffset');
  const links = await runToolContract(getDocument, { ...input, mode: 'proceedings', find });
  expectJsonParity(links);
  expect(links.structuredContent).toMatchObject({ found: true, proceedings: [] });
});

it('keeps an unseparated abbreviation in the literal document number', async () => {
  fetchDip.mockResolvedValueOnce(page([], 'end', 0));
  const result = await runToolContract(searchDocuments, {
    kind: 'paper',
    documentNumber: 'BT-Drs20/6875',
  });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    effectiveFilters: { documentNumber: 'BT-Drs20/6875' },
    items: [],
  });
});

it.each([
  { kind: 'paper', documentNumber: 'BT-Drs.' },
  { kind: 'paper', documentNumber: 'BT‑Drs.' },
  { kind: 'paper', documentNumber: 'BT–Drs.20/6875', chamber: 'BR' },
  { kind: 'paper', documentNumber: 'Drs', chamber: 'BR' },
  { kind: 'paper', documentNumber: 'Drucksache', chamber: 'BT' },
  { kind: 'protocol', documentNumber: 'PlPr.', chamber: 'BT' },
  { kind: 'protocol', documentNumber: ' BR PlPr  ' },
  { kind: 'protocol', documentNumber: 'bt - Plenarprotokoll' },
  { kind: 'paper', documentNumber: 'PlPr. 20/120', chamber: 'BT' },
  { kind: 'protocol', documentNumber: 'Drs. 20/6875', chamber: 'BT' },
  { kind: 'paper', documentNumber: 'Plenarprotokoll 20/120', chamber: 'BT' },
  { kind: 'protocol', documentNumber: 'BT-Plenarprotokoll 20/120', chamber: 'BR' },
] as const)('rejects incomplete or conflicting designations before HTTP (%j)', async (request) => {
  expectRecovery(
    await runToolContract(searchDocuments, request),
    'invalid_reference',
    'bundestag_list_reference',
  );
  expectRecovery(
    await runToolContract(getDocument, request),
    'invalid_reference',
    'bundestag_list_reference',
  );
  expect(fetchDip).not.toHaveBeenCalled();
});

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
