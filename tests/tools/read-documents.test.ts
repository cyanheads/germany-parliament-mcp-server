/** Tests for document identity, citation, Unicode text and reverse traversal. */

import { afterEach, expect, it, vi } from 'vitest';
import { getDocument } from '@/mcp-server/tools/definitions/get-document.tool.js';
import { documentTextWindow } from '@/mcp-server/tools/document-text-window.js';
import { disposePrintedPages } from '@/services/pdf/read-printed-pages.js';
import {
  continuation,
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
const pdfUrl = 'https://dserver.bundestag.de/btd/21/000/2100123.pdf';
const protocolPdfUrl = 'https://dserver.bundestag.de/brp/1099.pdf';
const paper = {
  id: '101',
  titel: 'Gesetzentwurf',
  dokumentart: 'Drucksache',
  dokumentnummer: '21/123',
  herausgeber: 'BT',
  datum: date,
  aktualisiert: updatedAt,
  wahlperiode: 21,
  fundstelle: { pdf_url: pdfUrl },
};
const protocol = {
  ...paper,
  id: '202',
  titel: 'Plenarsitzung',
  dokumentart: 'Plenarprotokoll',
  dokumentnummer: '1099',
  herausgeber: 'BR',
  fundstelle: { pdf_url: protocolPdfUrl },
};
const position = {
  id: '303',
  titel: 'Beratung',
  vorgang_id: '404',
  vorgangsposition: 'Beratung',
  zuordnung: 'BR',
  datum: date,
  aktualisiert: updatedAt,
  dokumentart: 'Drucksache',
  fundstelle: {
    id: '101',
    herausgeber: 'BT',
    dokumentnummer: '21/123',
    seite: '7A–8C',
    anfangsseite: 7,
    endseite: 8,
    anfangsquadrant: 'A',
    endquadrant: 'C',
    pdf_url: `${pdfUrl}#page=7`,
  },
};

function read(input: Parameters<typeof runToolContract<typeof getDocument>>[1]) {
  return runToolContract(getDocument, input);
}

it('reads the step range instead of the page appended to the paper number', async () => {
  fetchDip
    .mockResolvedValueOnce(page([paper], 'end', 1))
    .mockResolvedValueOnce(page([], 'end', 1))
    .mockResolvedValueOnce(Response.json(position))
    .mockResolvedValueOnce(
      pdfResponse(
        syntheticPdf([['Seven'], ['Eight']], {
          labels: { index: 0, firstPrinted: 7 },
        }),
      ),
    );
  const result = await read({
    kind: 'paper',
    documentNumber: 'BT-Drs. 21/123, S. 9',
    positionId: '303',
  });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    printedPageRange: { startPage: 7, endPage: 8 },
    pages: [{ text: 'Seven' }, { text: 'Eight' }],
  });
  expect(result.structuredContent).not.toHaveProperty('effectiveFilters.startPage');
});

function expectFailure(result: Awaited<ReturnType<typeof read>>, reason: string, recovery: string) {
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toMatchObject({
    error: { data: { reason, recovery: { hint: expect.stringContaining(recovery) } } },
  });
  expect(text(result)).toContain(recovery);
}

it('reads Unicode DIP text verbatim', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: 'A🗳e\u0301\n Z' }));
  const first = await read({
    kind: 'paper',
    documentId: ' 00101 ',
    offsetChars: 1,
    limitChars: 4,
  });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    found: true,
    effectiveFilters: { documentId: '101' },
    document: { citation: { designation: 'BT-Drs. 21/123', pdfUrl } },
    textStatus: 'available',
    textSource: 'dip',
    text: '🗳e\u0301\n',
    offsetChars: 1,
    endOffsetChars: 5,
    nextOffsetChars: 5,
    totalLengthChars: 7,
    textRevision: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(fetchDip.mock.calls.map(([url]) => url.pathname)).toEqual([
    '/api/v1/drucksache/101',
    '/api/v1/drucksache-text/101',
  ]);

  const { textRevision } = getDocument.output.parse(first.structuredContent);
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: 'A🗳e\u0301\n Z' }));
  const second = await read({ kind: 'paper', documentId: '101', offsetChars: 5, textRevision });
  expectJsonParity(second);
  expect(second.structuredContent).toMatchObject({ text: ' Z', endOffsetChars: 7, textRevision });
  expect(second.structuredContent).not.toHaveProperty('nextOffsetChars');
  expect(second.structuredContent).not.toHaveProperty('matchOffset');
});

it('folds Unicode simple case without expanding letters or dropping punctuation', async () => {
  fetchDip.mockImplementation(async (url) =>
    Response.json(url.pathname.includes('-text/') ? { ...paper, text: 'Kςẞ. ı İ ß ﬀ' } : paper),
  );
  const input = { kind: 'paper', documentId: '101' } as const;
  const match = await read({ ...input, find: 'KΣß.' });
  expectJsonParity(match);
  expect(match.structuredContent).toMatchObject({ matchOffset: 0 });
  for (const find of ['i', 'ss', 'ff', '.*']) {
    const miss = await read({ ...input, find });
    expectJsonParity(miss);
    expect(miss.structuredContent).toMatchObject({ matchOffset: null });
  }
});

it('finds equivalent typography and resumes at the later exact phrase', async () => {
  const phrase = '"A-B"';
  const source = '🗳„a—b“  "A-B"';
  fetchDip.mockImplementation(async (url) =>
    Response.json(url.pathname.includes('-text/') ? { ...paper, text: source } : paper),
  );
  const input = { kind: 'paper', documentId: '101', find: phrase } as const;
  const first = await read({ ...input, limitChars: 5 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    text: '„a—b“',
    matchOffset: 1,
    nextMatchOffset: 8,
  });
  const { textRevision } = getDocument.output.parse(first.structuredContent);
  const next = await read({ ...input, offsetChars: 8, textRevision });
  expectJsonParity(next);
  expect(next.structuredContent).toMatchObject({
    text: phrase,
    matchOffset: 8,
    nextMatchOffset: null,
    textRevision,
  });
});

it.each([
  ['a\u00a0\u2002\u2003\u2009\nb', 'A B', 0, null],
  ['‚A‘ ’B’', "'a'  'b'", 0, null],
  ['a–a—a‑a−a', 'a-a', 0, 2],
  ['a-a-a', 'a−a', 0, 2],
  ['🗳   a', ' a', 1, 2],
  ['X Anlage', ' Anlage ', null, null],
  ['Anlage ', ' Anlage ', null, null],
  ['Kos-\nten', 'Kosten', null, null],
  ['Öl', 'Ol', null, null],
  ['„A“', "'A'", null, null],
] as const)('matches %j against %j', async (source, find, matchOffset, nextMatchOffset) => {
  expect(await documentTextWindow({ text: source }, 0, 50, find)).toMatchObject({
    matchOffset,
    nextMatchOffset,
  });
});

it('resumes inside a whitespace run without returning an earlier start', async () => {
  const source = { text: '🗳  \nA' };
  expect(await documentTextWindow(source, 2, 4, ' A')).toMatchObject({
    matchOffset: 2,
    nextMatchOffset: 3,
    text: ' \nA',
  });
  expect(await documentTextWindow(source, 4, 4, ' A')).toMatchObject({ matchOffset: null });
});

it('matches typography across printed pages in original coordinates', async () => {
  const bytes = syntheticPdf([['Cover'], ['🗳A–'], ['B  C']], {
    labels: { index: 1, firstPrinted: 7 },
  });
  fetchDip.mockResolvedValueOnce(Response.json(paper)).mockResolvedValueOnce(pdfResponse(bytes));
  const result = await read({
    kind: 'paper',
    documentId: '101',
    startPage: 7,
    endPage: 8,
    find: 'a-b\nc',
  });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    matchOffset: 1,
    nextMatchOffset: null,
    pages: [
      { text: 'A–', offsetChars: 1 },
      { text: 'B C', offsetChars: 3 },
    ],
  });
});

it('locates and resumes literal Unicode matches with their original offsets', async () => {
  const sourceText = '🗳Àaà À.à.À.Ω';
  const input = { kind: 'paper', documentId: '101' } as const;
  fetchDip.mockImplementation(async (url) =>
    Response.json(url.pathname.includes('-text/') ? { ...paper, text: sourceText } : paper),
  );
  const ordinary = await read(input);
  const { textRevision } = getDocument.output.parse(ordinary.structuredContent);
  const first = await read({ ...input, find: 'à.À', limitChars: 2, textRevision });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    textRevision,
    text: 'À.',
    offsetChars: 5,
    endOffsetChars: 7,
    nextOffsetChars: 7,
    matchOffset: 5,
    nextMatchOffset: 7,
    totalLengthChars: 12,
  });
  const second = await read({ ...input, find: 'à.À', offsetChars: 7, textRevision });
  expectJsonParity(second);
  expect(second.structuredContent).toMatchObject({
    textRevision,
    text: 'à.À.Ω',
    offsetChars: 7,
    matchOffset: 7,
    nextMatchOffset: null,
  });
  const end = await read({ ...input, find: 'à.À', offsetChars: 8, textRevision });
  expectJsonParity(end);
  expect(end.structuredContent).toMatchObject({
    textRevision,
    text: '',
    matchOffset: null,
    nextMatchOffset: null,
    offsetChars: 12,
    endOffsetChars: 12,
    totalLengthChars: 12,
  });
  expect(end.structuredContent).not.toHaveProperty('nextOffsetChars');
  expectFailure(
    await read({ ...input, find: 'à.À', offsetChars: 13 }),
    'invalid_offset',
    'offsetChars 0',
  );
  expectFailure(
    await read({ ...input, find: 'missing', textRevision: 'old' }),
    'text_changed',
    'offsetChars 0',
  );
});

it('caps a phrase chunk after the selected match', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: `🗳A${'🗳'.repeat(40_000)}` }));
  const result = await read({ kind: 'paper', documentId: '101', find: 'a', limitChars: 40_001 });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    text: `A${'🗳'.repeat(39_999)}`,
    matchOffset: 1,
    nextMatchOffset: null,
    nextOffsetChars: 40_001,
    totalLengthChars: 40_002,
  });
});

it('leaves the match unknown when DIP text is unavailable', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  const result = await read({ kind: 'paper', documentId: '101', find: 'Anlage' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    textStatus: 'unavailable',
    textUnavailableReason: 'dip_text_unavailable',
  });
  expect(result.structuredContent).not.toHaveProperty('matchOffset');
  expect(result.structuredContent).not.toHaveProperty('nextMatchOffset');
});

it('searches across verified PDF page boundaries and resumes inside the range', async () => {
  const bytes = syntheticPdf([['Cover'], ['🗳X'], ['YXY'], ['XY']], {
    labels: { index: 1, firstPrinted: 7 },
  });
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json(position))
    .mockResolvedValueOnce(pdfResponse(bytes))
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json(paper));
  const first = await read({
    kind: 'paper',
    documentId: '101',
    positionId: '303',
    find: 'xy',
    limitChars: 2,
  });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    pages: [
      { printedPage: 7, physicalPage: 2, text: 'X', offsetChars: 1, endOffsetChars: 2 },
      { printedPage: 8, physicalPage: 3, text: 'Y', offsetChars: 2, endOffsetChars: 3 },
    ],
    offsetChars: 1,
    matchOffset: 1,
    nextMatchOffset: 3,
  });
  const { textRevision } = getDocument.output.parse(first.structuredContent);
  const selection = {
    kind: 'paper',
    documentId: '101',
    startPage: 7,
    endPage: 8,
    find: 'xy',
    textRevision,
  } as const;
  const second = await read({ ...selection, offsetChars: 3 });
  expectJsonParity(second);
  expect(second.structuredContent).toMatchObject({
    matchOffset: 3,
    nextMatchOffset: null,
    textRevision,
    pages: [{ printedPage: 8, physicalPage: 3, text: 'XY', offsetChars: 3, endOffsetChars: 5 }],
  });
  const end = await read({ ...selection, offsetChars: 4 });
  expectJsonParity(end);
  expect(end.structuredContent).toMatchObject({
    pages: [],
    matchOffset: null,
    nextMatchOffset: null,
  });
  expect(end.structuredContent).not.toHaveProperty('text');
  expect(end.structuredContent).not.toHaveProperty('nextOffsetChars');
});

it('reads and resumes the verified pages of a cited document', async () => {
  const bytes = syntheticPdf([['Cover'], ['A🗳BC'], ['DE']], {
    labels: { index: 1, firstPrinted: 7 },
  });
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json(position))
    .mockResolvedValueOnce(pdfResponse(bytes))
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json(position));
  const input = { kind: 'paper', documentId: '101', positionId: '303' } as const;
  const first = await read({ ...input, offsetChars: 1, limitChars: 4 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    found: true,
    positionCitation: {
      documentId: '101',
      publisher: 'BT',
      page: '7A–8C',
      startPage: 7,
      endPage: 8,
      startQuadrant: 'A',
      endQuadrant: 'C',
      pdfUrl: `${pdfUrl}#page=7`,
    },
    printedPageRange: { startPage: 7, endPage: 8 },
    textStatus: 'available',
    textSource: 'pdf',
    pages: [
      { printedPage: 7, physicalPage: 2, text: '🗳BC', offsetChars: 1, endOffsetChars: 4 },
      { printedPage: 8, physicalPage: 3, text: 'D', offsetChars: 4, endOffsetChars: 5 },
    ],
    offsetChars: 1,
    endOffsetChars: 5,
    nextOffsetChars: 5,
    totalLengthChars: 6,
    textRevision: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(first.structuredContent).not.toHaveProperty('text');
  expect(fetchDip.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    '/api/v1/drucksache/101',
    '/api/v1/vorgangsposition/303',
    '/btd/21/000/2100123.pdf',
  ]);
  const { textRevision } = getDocument.output.parse(first.structuredContent);
  const second = await read({ ...input, offsetChars: 5, textRevision });
  expectJsonParity(second);
  expect(second.structuredContent).toMatchObject({
    pages: [{ printedPage: 8, physicalPage: 3, text: 'E', offsetChars: 5, endOffsetChars: 6 }],
    endOffsetChars: 6,
    textRevision,
  });
  expect(second.structuredContent).not.toHaveProperty('nextOffsetChars');
  expect(
    fetchDip.mock.calls.filter(([url]) => new URL(url).hostname === 'dserver.bundestag.de'),
  ).toHaveLength(1);
});

it('reads a direct printed page of a protocol without retrieving DIP full text', async () => {
  fetchDip.mockResolvedValueOnce(Response.json(protocol)).mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([['Cover'], ['Sitzungsrede']], {
        labels: { index: 1, firstPrinted: 469 },
      }),
    ),
  );
  const input = { kind: 'protocol', documentId: '202', startPage: 469 } as const;
  const result = await read(input);
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    textSource: 'pdf',
    printedPageRange: { startPage: 469, endPage: 469 },
    pages: [{ printedPage: 469, physicalPage: 2, text: 'Sitzungsrede' }],
  });
  expect(fetchDip.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    '/api/v1/plenarprotokoll/202',
    '/brp/1099.pdf',
  ]);
});

it.each([
  [{ offsetChars: 5 }, 'invalid_offset'],
  [{ offsetChars: 1, textRevision: 'stale-revision' }, 'text_changed'],
] as const)('enforces offsets and revisions on PDF text (%j)', async (options, reason) => {
  fetchDip.mockResolvedValueOnce(Response.json(protocol)).mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([['Rede']], {
        labels: { index: 0, firstPrinted: 469 },
      }),
    ),
  );
  const input = { kind: 'protocol', documentId: '202', startPage: 469, ...options } as const;
  expectFailure(await read(input), reason, 'offsetChars 0');
});

it('resolves a Bundesrat protocol by designation and term and exposes its PDF when text is absent', async () => {
  const protocolPdf =
    'https://www.bundesrat.de/SharedDocs/downloads/DE/plenarprotokolle/2025/Plenarprotokoll-1099.pdf';
  fetchDip
    .mockResolvedValueOnce(
      page(
        [
          { ...protocol, id: '203', herausgeber: 'BT' },
          { ...protocol, id: '204', wahlperiode: 20 },
          { ...protocol, fundstelle: { pdf_url: protocolPdf } },
        ],
        'end',
        3,
      ),
    )
    .mockResolvedValueOnce(page([], 'end', 3))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  const result = await read({
    kind: 'protocol',
    documentNumber: 'BR-PlPr. 1099',
    chamber: 'Bundesrat',
    term: 21,
  });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    found: true,
    effectiveFilters: { kind: 'protocol', documentNumber: '1099', chamber: 'BR', term: 21 },
    document: { id: '202', citation: { designation: 'BR-PlPr. 1099', pdfUrl: protocolPdf } },
    textStatus: 'unavailable',
    textUnavailableReason: 'dip_text_unavailable',
    guidance: expect.stringContaining('official PDF'),
  });
  expect(result.structuredContent).not.toHaveProperty('text');
  const query = fetchDip.mock.calls[0]?.[0];
  expect(query?.pathname).toBe('/api/v1/plenarprotokoll');
  expect(query?.searchParams.get('f.dokumentnummer')).toBe('1099');
  expect(query?.searchParams.get('f.zuordnung')).toBe('BR');
  expect(query?.searchParams.get('f.wahlperiode')).toBe('21');
  expect(fetchDip.mock.calls[2]?.[0].pathname).toBe('/api/v1/plenarprotokoll-text/202');
});

it.each([
  { documentNumber: 'BT-PlPr. 21/123', chamber: 'BT' },
  { documentNumber: 'BR-Drs. 21/123', chamber: 'BT' },
  { documentNumber: '21/123' },
  { documentId: '101', documentNumber: '21/123', chamber: 'BT' },
  { documentId: '101', term: 21 },
] as const)('rejects conflicting document references before HTTP (%j)', async (input) => {
  expectFailure(
    await read({ kind: 'paper', ...input }),
    'invalid_reference',
    'bundestag_list_reference',
  );
  expect(fetchDip).not.toHaveBeenCalled();
});

it.each([
  [{ mode: 'text' }, 'BT', 'chamber: "BT"'],
  [{ mode: 'text', positionId: '303' }, 'BT', 'chamber: "BT"'],
  [{ mode: 'text', startPage: 7 }, 'BT', 'chamber: "BT"'],
  [{ mode: 'proceedings' }, 'BT', 'chamber: "BT"'],
  [{ mode: 'text' }, 'Other Publisher', 'omit chamber'],
] as const)(
  'reports a by-ID publisher disagreement before following %j with publisher %s',
  async (options, publisher, hint) => {
    fetchDip.mockResolvedValueOnce(Response.json({ ...paper, herausgeber: publisher }));
    const result = await read({ kind: 'paper', documentId: '101', chamber: 'BR', ...options });
    expectFailure(result, 'invalid_reference', hint);
    expect(result.structuredContent).toMatchObject({
      error: {
        message: expect.stringContaining(publisher),
        data: {
          documentId: '101',
          publisher,
          recovery: { hint: expect.stringContaining('same documentId') },
        },
      },
    });
    expect(text(result)).toContain(publisher);
    expect(text(result)).toContain('same documentId');
    expect(fetchDip.mock.calls.map(([url]) => url.pathname)).toEqual(['/api/v1/drucksache/101']);
  },
);

it('returns a miss for an absent document ID with a chamber', async () => {
  fetchDip.mockResolvedValueOnce(new Response(null, { status: 404 }));
  const result = await read({ kind: 'paper', documentId: '101', chamber: 'BT' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({ found: false });
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

it('returns a miss when no number and chamber match exactly', async () => {
  fetchDip
    .mockResolvedValueOnce(page([{ ...paper, herausgeber: 'BR' }], 'end', 1))
    .mockResolvedValueOnce(page([], 'end', 1));
  const result = await read({ kind: 'paper', documentNumber: '21/123', chamber: 'BT' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({ found: false });
  expect(fetchDip).toHaveBeenCalledTimes(2);
});

it('reports wrong-kind metadata before checking its publisher', async () => {
  fetchDip.mockResolvedValueOnce(Response.json({ ...protocol, id: '101' }));
  const result = await read({ kind: 'paper', documentId: '101', chamber: 'BT' });
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toMatchObject({
    error: {
      message: 'DIP returned the wrong document kind.',
      data: { reason: 'dip_invalid_response' },
    },
  });
  expect(text(result)).toContain('DIP returned the wrong document kind.');
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

it.each([
  { startPage: 8, endPage: 7 },
  { endPage: 8 },
  { positionId: '303', startPage: 7 },
] as const)('rejects an invalid printed-page selector before HTTP (%j)', async (input) => {
  const result = await read({ kind: 'protocol', documentId: '202', ...input });
  expectFailure(result, 'invalid_selector', 'startPage');
  expect(fetchDip).not.toHaveBeenCalled();
});

it('returns the citation and an unavailable reason when the printed range cannot be proved', async () => {
  fetchDip.mockResolvedValueOnce(Response.json(paper)).mockResolvedValueOnce(
    Response.json({
      ...position,
      fundstelle: { ...position.fundstelle, seite: 'ff.', endseite: null },
    }),
  );
  const result = await read({ kind: 'paper', documentId: '101', positionId: '303' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    found: true,
    textSource: 'pdf',
    textStatus: 'unavailable',
    textUnavailableReason: 'missing_printed_page_range',
    positionCitation: { page: 'ff.', pdfUrl: `${pdfUrl}#page=7` },
    guidance: expect.stringContaining('official PDF link'),
  });
  expect(result.structuredContent).not.toHaveProperty('pages');
  expect(fetchDip).toHaveBeenCalledTimes(2);
});

it('keeps the official citation and recovery when a PDF exceeds the download limit', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(protocol))
    .mockResolvedValueOnce(new Response(null, { headers: { 'Content-Length': '16777217' } }));
  const result = await read({ kind: 'protocol', documentId: '202', startPage: 469 });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    document: { citation: { pdfUrl: protocolPdfUrl } },
    textStatus: 'unavailable',
    textUnavailableReason: 'pdf_too_large',
    guidance: 'Open the official PDF link. The PDF exceeds the 16 MiB download limit.',
  });
  expect(result.structuredContent).not.toHaveProperty('text');
});

it('keeps the official citation when no PDF page matches the requested number', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(protocol))
    .mockResolvedValueOnce(
      pdfResponse(syntheticPdf([['A physical page without a printed label']])),
    );
  const input = { kind: 'protocol', documentId: '202', startPage: 469 } as const;
  const result = await read(input);
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    found: true,
    document: { citation: { pdfUrl: protocolPdfUrl } },
    textSource: 'pdf',
    textStatus: 'unavailable',
    textUnavailableReason: 'printed_pages_unmapped',
    printedPageRange: { startPage: 469, endPage: 469 },
    guidance: expect.stringContaining('official PDF link'),
  });
  expect(result.structuredContent).not.toHaveProperty('pages');
  expect(fetchDip).toHaveBeenCalledTimes(2);
});

it('reports an empty by-number lookup without requesting text', async () => {
  fetchDip
    .mockResolvedValueOnce(page([{ ...paper, dokumentnummer: '21/123-A' }], 'end', 1))
    .mockResolvedValueOnce(page([], 'end', 1));
  const result = await read({ kind: 'paper', documentNumber: '21/123', chamber: 'BT' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    found: false,
    guidance: expect.stringContaining('bundestag_search_documents'),
  });
  expect(fetchDip.mock.calls.map(([url]) => url.pathname)).toEqual([
    '/api/v1/drucksache',
    '/api/v1/drucksache',
  ]);
});

it('caps oversized Unicode windows and resumes at the first unserved code point', async () => {
  const input = { kind: 'paper', documentId: '101', limitChars: 40_001 } as const;
  const record = { ...paper, text: `${'🗳'.repeat(40_000)}Z` };
  for (let i = 0; i < 2; i++) {
    fetchDip
      .mockResolvedValueOnce(Response.json(paper))
      .mockResolvedValueOnce(Response.json(record));
  }
  const first = await read(input);
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    text: '🗳'.repeat(40_000),
    nextOffsetChars: 40_000,
    limitNotice: expect.stringContaining('40000'),
  });
  const { nextOffsetChars, textRevision } = getDocument.output.parse(first.structuredContent);
  const last = await read({ ...input, offsetChars: nextOffsetChars, textRevision });
  expectJsonParity(last);
  expect(last.structuredContent).toMatchObject({
    text: 'Z',
    endOffsetChars: 40_001,
    limitNotice: expect.stringContaining('40000'),
  });
  expect(last.structuredContent).not.toHaveProperty('nextOffsetChars');
});

it('rejects a text record with a conflicting number', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(
      Response.json({ ...paper, dokumentnummer: '21/124', text: 'Andere Vorlage' }),
    );
  const result = await read({ kind: 'paper', documentId: '101' });
  expectFailure(result, 'dip_invalid_response', 'Report a repeated invalid response');
});

it('reports ambiguity found across upstream pages', async () => {
  fetchDip
    .mockResolvedValueOnce(page([paper], 'next', 2))
    .mockResolvedValueOnce(page([paper, { ...paper, id: '102', wahlperiode: 20 }], 'end', 2));
  const result = await read({ kind: 'paper', documentNumber: '21/123', chamber: 'BT' });
  expectFailure(result, 'ambiguous_document', 'bundestag_search_documents');
  expect(result.structuredContent).toMatchObject({
    error: {
      data: {
        candidates: [
          { documentId: '101', term: 21 },
          { documentId: '102', term: 20 },
        ],
      },
    },
  });
  expect(fetchDip.mock.calls[1]?.[0].searchParams.get('cursor')).toBe('next');
  expect(fetchDip).toHaveBeenCalledTimes(2);
});

it('reports ambiguity when the second match arrives on a page fetched as the deadline passes', async () => {
  const now = performance.now.bind(performance);
  let late = false;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + (late ? 60_000 : 0));
  fetchDip.mockResolvedValueOnce(page([paper], 'next', 2)).mockImplementationOnce(async () => {
    late = true;
    return page([{ ...paper, id: '102', wahlperiode: 20 }], 'end', 2);
  });
  try {
    const result = await read({ kind: 'paper', documentNumber: '21/123', chamber: 'BT' });
    expectFailure(result, 'ambiguous_document', 'bundestag_search_documents');
    expect(result.structuredContent).toMatchObject({
      error: {
        data: {
          candidates: [
            { documentId: '101', term: 21 },
            { documentId: '102', term: 20 },
          ],
        },
      },
    });
  } finally {
    clock.mockRestore();
  }
});

it('resolves a unique document after an earlier candidate page and a repeated exact match', async () => {
  fetchDip
    .mockResolvedValueOnce(page([{ ...paper, dokumentnummer: '21/123-A' }], 'next', 2))
    .mockResolvedValueOnce(page([paper], 'end', 2))
    .mockResolvedValueOnce(page([paper], 'end', 2))
    .mockResolvedValueOnce(Response.json({ ...paper, text: 'Antrag' }));
  const result = await read({ kind: 'paper', documentNumber: '21/123', chamber: 'BT' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    found: true,
    document: { id: '101' },
    text: 'Antrag',
  });
  expect(fetchDip.mock.calls.map(([url]) => url.searchParams.get('cursor'))).toEqual([
    null,
    'next',
    'end',
    null,
  ]);
});

it.each([false, true])(
  'reports incomplete number resolution at the shared deadline (exact match seen: %s)',
  async (foundCandidate) => {
    const firstDeadline = new AbortController();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    let first = true;
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      if (ms !== 24_000 || !first) return timeout(ms);
      first = false;
      return firstDeadline.signal;
    });
    let pages = 0;
    fetchDip.mockImplementation(async () => {
      pages++;
      if (pages === 9) firstDeadline.abort(new DOMException('Deadline expired', 'TimeoutError'));
      if (pages === 10) return page([], '9', 1);
      return page(pages === 1 && foundCandidate ? [paper] : [], String(pages), 1);
    });
    try {
      const result = await read({ kind: 'paper', documentNumber: '21/123', chamber: 'BT' });
      expectFailure(result, 'document_lookup_incomplete', 'matching document ID');
      expect(fetchDip).toHaveBeenCalledTimes(9);
    } finally {
      timeoutSpy.mockRestore();
    }
  },
);

it('rejects an oversized DIP text response even with a short requested text window', async () => {
  const body = new TextEncoder().encode(JSON.stringify({ ...paper, text: 'A'.repeat(8_388_608) }));
  const cancel = vi.fn();
  let sent = false;
  const stream = new ReadableStream(
    {
      pull(controller) {
        if (sent) controller.close();
        else {
          sent = true;
          controller.enqueue(body);
        }
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(new Response(stream, { headers: { 'content-length': '1' } }));
  const result = await read({ kind: 'paper', documentId: '101', limitChars: 1 });
  expectFailure(result, 'dip_invalid_response', 'Report a repeated invalid response');
  expect(text(result)).toContain('exceeded');
  expect(cancel).toHaveBeenCalledOnce();
  expect(fetchDip).toHaveBeenCalledTimes(2);
});

it.each([{ id: '102' }, { herausgeber: 'BR' }, { dokumentart: 'Plenarprotokoll' }])(
  'rejects a step citing a different document (%j)',
  async (override) => {
    fetchDip
      .mockResolvedValueOnce(Response.json(paper))
      .mockResolvedValueOnce(
        Response.json({ ...position, fundstelle: { ...position.fundstelle, ...override } }),
      );
    const result = await read({ kind: 'paper', documentId: '101', positionId: '303' });
    expectFailure(result, 'position_document_mismatch', 'bundestag_get_proceeding');
    expect(fetchDip).toHaveBeenCalledTimes(2);
  },
);

it.each([
  [{ offsetChars: 4 }, 'invalid_offset'],
  [{ offsetChars: 1, textRevision: 'old' }, 'text_changed'],
] as const)('recovers from a bad offset or stale revision (%j)', async (input, reason) => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: 'Ä🗳Z' }));
  expectFailure(
    await read({ kind: 'paper', documentId: '101', ...input }),
    reason,
    'offsetChars 0',
  );
});

it('accepts the character cap and the exact end offset', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: '🗳'.repeat(40_001) }))
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: '🗳' }));
  const capped = await read({ kind: 'paper', documentId: '101', limitChars: 40_000 });
  expectJsonParity(capped);
  expect(capped.structuredContent).toMatchObject({
    nextOffsetChars: 40_000,
    totalLengthChars: 40_001,
  });
  expect(getDocument.output.parse(capped.structuredContent).text).toBe('🗳'.repeat(40_000));
  const end = await read({ kind: 'paper', documentId: '101', offsetChars: 1 });
  expectJsonParity(end);
  expect(end.structuredContent).toMatchObject({ text: '', endOffsetChars: 1 });
  expect(end.structuredContent).not.toHaveProperty('nextOffsetChars');
});

it.each([
  ['paper', paper, 'f.drucksache'],
  ['protocol', protocol, 'f.plenarprotokoll'],
] as const)('pages the complete reverse join for %s', async (kind, document, filter) => {
  const proceeding = {
    titel: 'Beratung',
    vorgangstyp: 'Gesetzgebung',
    wahlperiode: 21,
    aktualisiert: updatedAt,
  };
  fetchDip
    .mockResolvedValueOnce(
      Response.json({
        ...document,
        vorgangsbezug: [{ ...proceeding, id: '401' }],
        vorgangsbezug_anzahl: 2,
      }),
    )
    .mockResolvedValueOnce(page([{ ...proceeding, id: '401' }], 'next', 2))
    .mockResolvedValueOnce(Response.json(document))
    .mockResolvedValueOnce(
      page([{ ...proceeding, id: '402', initiative: ['Bundesrat'] }], 'end', 2),
    );
  const input = { kind, documentId: document.id, mode: 'proceedings' as const };
  const first = await read({ ...input, limit: 1 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    proceedings: [{ id: '401' }],
    matchedSoFar: 1,
    nextCursor: expect.any(String),
  });
  const second = await read({ ...input, cursor: continuation(first) });
  expectJsonParity(second);
  expect(second.structuredContent).toMatchObject({
    proceedings: [{ id: '402', initiatives: ['Bundesrat'] }],
    matchedSoFar: 2,
    totalCount: 2,
  });
  expect(second.structuredContent).not.toHaveProperty('nextCursor');
  expect(fetchDip).toHaveBeenCalledTimes(4);
  for (const index of [1, 3]) {
    const url = fetchDip.mock.calls[index]?.[0];
    expect(url?.pathname).toBe('/api/v1/vorgang');
    expect(url?.searchParams.get(filter)).toBe(document.id);
  }
});

it('rejects a reverse lookup cursor reused with a different selector for the same document', async () => {
  const proceeding = {
    titel: 'Beratung',
    vorgangstyp: 'Gesetzgebung',
    wahlperiode: 21,
    aktualisiert: updatedAt,
  };
  const reverseRequests: URL[] = [];
  fetchDip.mockImplementation(async (url) => {
    switch (url.pathname) {
      case '/api/v1/drucksache':
        return page(url.searchParams.has('cursor') ? [] : [paper], 'paper-end', 1);
      case '/api/v1/drucksache/101':
        return Response.json(paper);
      case '/api/v1/vorgang':
        reverseRequests.push(url);
        switch (url.searchParams.get('cursor')) {
          case null:
            return page([{ ...proceeding, id: '401' }], 'first', 2);
          case 'first':
            return page([{ ...proceeding, id: '402' }], 'last', 2);
          default:
            return page([], 'last', 2);
        }
      default:
        return new Response(null, { status: 418 });
    }
  });
  const input = {
    kind: 'paper',
    mode: 'proceedings',
    documentNumber: '21/123',
    chamber: 'BT',
    term: 21,
  } as const;
  const first = await read({ ...input, limit: 1 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    document: { id: '101' },
    proceedings: [{ id: '401' }],
  });
  const cursor = continuation(first);
  const switched = await read({ kind: 'paper', mode: 'proceedings', documentId: '101', cursor });
  expectFailure(switched, 'invalid_cursor', 'Restart the same tool without its cursor');
  expect(reverseRequests).toHaveLength(1);

  const resumed = await read({ ...input, documentNumber: 'BT-Drs. 21/123', cursor });
  expectJsonParity(resumed);
  expect(resumed.structuredContent).toMatchObject({
    document: { id: '101' },
    proceedings: [{ id: '402' }],
    matchedSoFar: 2,
    totalCount: 2,
  });
});
