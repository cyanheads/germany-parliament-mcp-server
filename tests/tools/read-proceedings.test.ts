/** Tests for proceeding detail, chamber selection and chronological step traversal. */

import { expect, it } from 'vitest';
import { getDocument } from '@/mcp-server/tools/definitions/get-document.tool.js';
import { getProceeding } from '@/mcp-server/tools/definitions/get-proceeding.tool.js';
import { searchDocuments } from '@/mcp-server/tools/definitions/search-documents.tool.js';
import { searchProceedings } from '@/mcp-server/tools/definitions/search-proceedings.tool.js';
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

const fetchDip = useDip();
const gazettePdf = 'https://www.recht.bund.de/bgbl/1/2025/122/VO.html';
const proceeding = {
  id: '404',
  titel: 'Ein Gesetz',
  vorgangstyp: 'Gesetzgebung',
  wahlperiode: 21,
  aktualisiert: updatedAt,
  abstract: '  Auszug\nZweiter Absatz. ',
  deskriptor: [{ name: 'Verkehr', typ: 'Sachdeskriptor', fundstelle: false }],
  gesta: 'F001',
  ratsdok: '1234/25',
  kom: 'COM(2025) 21',
  sek: 'SWD(2025) 17',
  zustimmungsbeduerftigkeit: [
    'Nein, laut Gesetzentwurf (Drs 170/23)',
    'Nein, laut Verkündung (BGBl I)',
  ],
  inkrafttreten: [{ datum: '2025-06-01', erlaeuterung: 'Artikel 2' }],
  verkuendung: [{ fundstelle: 'BGBl. 2025 I Nr. 122', pdf_url: gazettePdf, seite: '3' }],
};
const pdfUrl = 'https://dserver.bundestag.de/btp/21/21005.pdf#page=27';
const step = {
  id: '700',
  titel: 'Beratung',
  vorgang_id: '404',
  vorgangsposition: 'Ausschussüberweisung',
  zuordnung: 'BR',
  datum: date,
  aktualisiert: updatedAt,
  gang: true,
  fortsetzung: false,
  urheber: [{ rolle: 'I', einbringer: false }],
  ueberweisung: [{ ausschuss: 'Verkehrsausschuss', ausschuss_kuerzel: 'Vk', federfuehrung: true }],
  beschlussfassung: [{ beschlusstenor: 'angenommen', seite: '27B', abstimmungsart: 'Abstimmung' }],
  dokumentart: 'Plenarprotokoll',
  fundstelle: {
    id: '505',
    herausgeber: 'BT',
    dokumentnummer: '21/5',
    seite: '27B',
    pdf_url: pdfUrl,
  },
};

function read(input: Parameters<typeof runToolContract<typeof getProceeding>>[1]) {
  return runToolContract(getProceeding, input);
}

it('preserves the sitting remark on protocol search and lookup only when present', async () => {
  const remark =
    'Gemeinsame Sitzung mit dem Deutschen Bundestag; Eidesleistung des Bundespräsidenten';
  const protocol = {
    id: '882',
    titel: 'Sitzung',
    dokumentnummer: '955',
    dokumentart: 'Plenarprotokoll',
    herausgeber: 'BR',
    datum: date,
    aktualisiert: updatedAt,
    sitzungsbemerkung: remark,
  };
  fetchDip
    .mockResolvedValueOnce(
      page([protocol, { ...protocol, id: '883', sitzungsbemerkung: null }], 'end', 2),
    )
    .mockResolvedValueOnce(Response.json(protocol))
    .mockResolvedValueOnce(page([], 'end', 0));
  const list = await runToolContract(searchDocuments, { kind: 'protocol', chamber: 'BR' });
  expectJsonParity(list);
  expect(list.structuredContent).toHaveProperty('items.0.sittingRemark', remark);
  expect(list.structuredContent).not.toHaveProperty('items.1.sittingRemark');
  const result = await runToolContract(getDocument, {
    kind: 'protocol',
    documentId: '882',
    mode: 'proceedings',
  });
  expectJsonParity(result);
  expect(result.structuredContent).toHaveProperty('document.sittingRemark', remark);
});

it('keeps sparse and non-lead step ministries distinct from missing data', async () => {
  const ressort = [
    { titel: 'Inneres', federfuehrend: false },
    { titel: 'Justiz' },
    { federfuehrend: true },
  ];
  fetchDip.mockResolvedValueOnce(Response.json(proceeding)).mockResolvedValueOnce(
    page(
      [
        { ...step, ressort },
        { ...step, id: '701', ressort: null },
      ],
      'last',
      2,
    ),
  );
  const result = await read({ proceedingId: '404' });
  expectJsonParity(result);
  const { positions } = getProceeding.output.parse(result.structuredContent);
  expect(positions?.[0]?.ministries).toEqual([
    { name: 'Inneres', lead: false },
    { name: 'Justiz' },
    { lead: true },
  ]);
  expect(result.structuredContent).not.toHaveProperty('positions.1.ministries');
});

it('keeps a buffered native result until its final row is emitted', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(page([step, { ...step, id: '701' }], 'next', 2))
    .mockResolvedValueOnce(Response.json(proceeding));
  const first = await read({ proceedingId: '404', limit: 1 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({ positions: [{ id: '700' }], totalCount: 2 });
  const last = await read({ proceedingId: '404', limit: 1, cursor: continuation(first) });
  expectJsonParity(last);
  expect(last.structuredContent).toMatchObject({ positions: [{ id: '701' }], matchedSoFar: 2 });
  expect(last.structuredContent).not.toHaveProperty('nextCursor');
});

it('keeps DIP order across pages, including same-date, supplement and uncited steps', async () => {
  const uncited = {
    id: '699',
    titel: 'Fortsetzung',
    vorgang_id: '404',
    vorgangsposition: 'Fortsetzung',
    zuordnung: 'BT',
    datum: date,
    aktualisiert: updatedAt,
    fortsetzung: true,
  };
  fetchDip
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(
      page(
        [{ ...step, abstract: '  Empfehlung: Anrufung\nAusschuss für Verkehr. ' }, uncited],
        'next',
        3,
      ),
    )
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(
      page([{ ...uncited, id: '701', zuordnung: 'BV', nachtrag: true, abstract: null }], 'end', 3),
    );

  const first = await read({ proceedingId: ' 00404 ', limit: 1 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    found: true,
    effectiveFilters: { proceedingId: '404' },
    proceeding: {
      id: '404',
      abstract: '  Auszug\nZweiter Absatz. ',
      descriptors: [{ name: 'Verkehr', type: 'Sachdeskriptor', central: false }],
      gestaNumber: 'F001',
      councilDocumentNumber: '1234/25',
      commissionDocumentNumber: 'COM(2025) 21',
      commissionStaffDocumentNumber: 'SWD(2025) 17',
      consentRequirement: [
        'Nein, laut Gesetzentwurf (Drs 170/23)',
        'Nein, laut Verkündung (BGBl I)',
      ],
      entryIntoForce: [{ date: '2025-06-01', explanation: 'Artikel 2' }],
      promulgations: [{ citation: 'BGBl. 2025 I Nr. 122', pdfUrl: gazettePdf, page: '3' }],
    },
    positions: [
      {
        id: '700',
        abstract: '  Empfehlung: Anrufung\nAusschuss für Verkehr. ',
        chamber: 'BR',
        date,
        milestone: true,
        continuation: false,
        originators: [{ role: 'I', isIntroducer: false }],
        referrals: [{ committee: 'Verkehrsausschuss', committeeCode: 'Vk', lead: true }],
        decisions: [{ outcome: 'angenommen', page: '27B', votingMethod: 'Abstimmung' }],
        documentCitation: {
          documentId: '505',
          kind: 'protocol',
          publisher: 'BT',
          designation: 'BT-PlPr. 21/5',
          page: '27B',
          pdfUrl,
        },
      },
    ],
    returnedCount: 1,
    matchedSoFar: 1,
    totalCount: 3,
    nextCursor: expect.any(String),
  });

  const second = await read({
    proceedingId: '404',
    cursor: continuation(first),
  });
  expectJsonParity(second);
  expect(second.structuredContent).toMatchObject({
    positions: [
      { id: '699', date, continuation: true, chamber: 'BT' },
      { id: '701', supplement: true, chamber: 'BV' },
    ],
    returnedCount: 2,
    matchedSoFar: 3,
    totalCount: 3,
  });
  expect(second.structuredContent).not.toHaveProperty('nextCursor');
  expect(text(second)).not.toContain('documentCitation');
  expect(second.structuredContent).not.toHaveProperty('positions.0.abstract');
  expect(second.structuredContent).not.toHaveProperty('positions.1.abstract');
  expect(fetchDip).toHaveBeenCalledTimes(4);
  for (const index of [1, 3]) {
    const url = fetchDip.mock.calls[index]?.[0];
    expect(url?.pathname).toBe('/api/v1/vorgangsposition');
    expect(url?.searchParams.get('f.vorgang')).toBe('404');
    expect(url?.searchParams.has('f.zuordnung')).toBe(false);
  }
  expect(fetchDip.mock.calls[3]?.[0].searchParams.get('cursor')).toBe('next');
});

it('preserves DIP consent statements and leaves unknown consent absent in search rows', async () => {
  const { zustimmungsbeduerftigkeit: _consent, ...sparse } = proceeding;
  fetchDip.mockResolvedValueOnce(
    page(
      [
        proceeding,
        { ...sparse, id: '405' },
        { ...sparse, id: '406', zustimmungsbeduerftigkeit: null },
      ],
      'end',
      3,
    ),
  );
  const result = await runToolContract(searchProceedings, {
    term: 21,
    proceedingType: 'Gesetzgebung',
  });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    items: [
      {
        id: '404',
        consentRequirement: [
          'Nein, laut Gesetzentwurf (Drs 170/23)',
          'Nein, laut Verkündung (BGBl I)',
        ],
      },
      { id: '405' },
      { id: '406' },
    ],
  });
  expect(result.structuredContent).not.toHaveProperty('items.1.consentRequirement');
  expect(result.structuredContent).not.toHaveProperty('items.2.consentRequirement');
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

it('reports a malformed DIP step abstract with the position route and recovery', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(page([{ ...step, abstract: ['unexpected'] }], 'end', 1));
  const result = await read({ proceedingId: '404' });
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toMatchObject({
    error: { data: { reason: 'dip_invalid_response', route: 'vorgangsposition' } },
  });
  expect(text(result)).toContain('Report a repeated invalid response');
});

it('reports malformed DIP consent statements with the proceeding route and recovery', async () => {
  fetchDip.mockResolvedValueOnce(
    page([{ ...proceeding, zustimmungsbeduerftigkeit: 'unexpected' }], 'end', 1),
  );
  const result = await runToolContract(searchProceedings, { term: 21 });
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toMatchObject({
    error: { data: { reason: 'dip_invalid_response', route: 'vorgang' } },
  });
  expect(text(result)).toContain('Report a repeated invalid response');
});

it.each([
  ['paper', 'Drucksache', 'f.drucksache'],
  ['protocol', 'Plenarprotokoll', 'f.plenarprotokoll'],
] as const)(
  'preserves DIP consent statements on proceedings linked to a %s',
  async (kind, dokumentart, filter) => {
    fetchDip
      .mockResolvedValueOnce(
        Response.json({
          id: '505',
          titel: 'Beratung',
          dokumentart,
          dokumentnummer: '21/5',
          herausgeber: 'BT',
          datum: date,
          aktualisiert: updatedAt,
          wahlperiode: 21,
        }),
      )
      .mockResolvedValueOnce(page([proceeding], 'end', 1));
    const result = await runToolContract(getDocument, {
      kind,
      documentId: '505',
      mode: 'proceedings',
    });
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      proceedings: [
        {
          id: '404',
          consentRequirement: [
            'Nein, laut Gesetzentwurf (Drs 170/23)',
            'Nein, laut Verkündung (BGBl I)',
          ],
        },
      ],
    });
    expect(fetchDip).toHaveBeenCalledTimes(2);
    expect(fetchDip.mock.calls[1]?.[0].searchParams.get(filter)).toBe('505');
  },
);

it('keeps detail visible when a chamber has no steps', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(page([], 'empty', 0))
    .mockResolvedValueOnce(page([], 'empty', 0));
  const result = await read({ proceedingId: '404', chamber: 'Europakammer' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    found: true,
    effectiveFilters: { proceedingId: '404', chamber: 'EK' },
    proceeding: { id: '404', gestaNumber: 'F001' },
    positions: [],
    returnedCount: 0,
    matchedSoFar: 0,
    totalCount: 0,
    guidance: expect.stringContaining('Omit chamber'),
  });
  expect(fetchDip.mock.calls[0]?.[0].searchParams.has('f.zuordnung')).toBe(false);
  expect(fetchDip.mock.calls[1]?.[0].searchParams.get('f.zuordnung')).toBe('EK');
});

it('reports a missing proceeding and skips its position lookup', async () => {
  fetchDip.mockResolvedValueOnce(new Response(null, { status: 404 }));
  const result = await read({ proceedingId: '404' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    found: false,
    guidance: expect.stringContaining('bundestag_search_proceedings'),
  });
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

it('returns at most 100 steps and keeps the remaining row available', async () => {
  const rows = Array.from({ length: 101 }, (_, index) => ({
    ...step,
    id: String(700 + index),
  }));
  fetchDip
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(page(rows.slice(0, 100), 'next', 101))
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(page(rows.slice(100), 'end', 101))
    .mockResolvedValueOnce(page([], 'end', 101));
  const first = await read({ proceedingId: '404', limit: 100 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    returnedCount: 100,
    matchedSoFar: 100,
    totalCount: 101,
  });
  const second = await read({ proceedingId: '404', limit: 100, cursor: continuation(first) });
  expectJsonParity(second);
  expect(second.structuredContent).toMatchObject({
    positions: [{ id: '800' }],
    returnedCount: 1,
    matchedSoFar: 101,
    totalCount: 101,
  });
  expect(second.structuredContent).not.toHaveProperty('nextCursor');
});

it.each([{ vorgang_id: '405' }, { zuordnung: 'BT' }])(
  'rejects a step outside the requested parent or chamber (%j)',
  async (override) => {
    fetchDip
      .mockResolvedValueOnce(Response.json(proceeding))
      .mockResolvedValueOnce(page([{ ...step, ...override }], 'end', 1));
    const result = await read({ proceedingId: '404', chamber: 'BR', limit: 1 });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'dip_invalid_response', proceedingId: '404' } },
    });
    expect(text(result)).toContain('Report a repeated invalid response');
  },
);

it('rejects cursor reuse under a different chamber without fetching another positions page', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(page([step], 'next', 2))
    .mockResolvedValueOnce(Response.json(proceeding));
  const first = await read({ proceedingId: '404', chamber: 'BR', limit: 1 });
  expectJsonParity(first);
  const result = await read({
    proceedingId: '404',
    chamber: 'BT',
    cursor: continuation(first),
  });
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toMatchObject({ error: { data: { reason: 'invalid_cursor' } } });
  expect(text(result)).toContain('Restart the same tool without its cursor');
  expect(
    fetchDip.mock.calls.filter(([url]) => url.pathname.endsWith('/vorgangsposition')),
  ).toHaveLength(1);
});

it('validates ID and row limits before making a request', async () => {
  const invalidId = await read({ proceedingId: '0' });
  expect(invalidId.isError).toBe(true);
  expect(invalidId.structuredContent).toMatchObject({
    error: { data: { reason: 'invalid_reference' } },
  });
  expect(text(invalidId)).toContain('bundestag_list_reference');
  for (const limit of [0, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const result = await read({ proceedingId: '404', limit });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('limit');
  }
  expect(fetchDip).not.toHaveBeenCalled();
});
