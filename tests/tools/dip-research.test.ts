/** @fileoverview DIP research filters, record metadata, and citation contracts. */

import { JsonRpcErrorCode as Code } from '@cyanheads/mcp-ts-core/errors';
import { expect, it } from 'vitest';
import { getDocument } from '@/mcp-server/tools/definitions/get-document.tool.js';
import { getProceeding } from '@/mcp-server/tools/definitions/get-proceeding.tool.js';
import { listReference } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import { searchActivities } from '@/mcp-server/tools/definitions/search-activities.tool.js';
import { searchDocuments } from '@/mcp-server/tools/definitions/search-documents.tool.js';
import { searchPersons } from '@/mcp-server/tools/definitions/search-persons.tool.js';
import { searchProceedings } from '@/mcp-server/tools/definitions/search-proceedings.tool.js';
import { dipQuery } from '@/services/dip/dip-query.js';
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

it.each([
  ['Frage 53', '53'],
  ['53.', '53'],
  ['frAge 053.', '053'],
  ['Frage A.16.', 'A.16'],
  ['Frage 96, 97.', '96, 97'],
  ['Frage 51-53.', '51-53'],
  ['Frage 3a.', '3a'],
] as const)('routes printed %s on both question endpoints', async (questionNumber, native) => {
  fetchDip
    .mockResolvedValueOnce(Response.json(compilation))
    .mockResolvedValueOnce(page([], 'empty', 0))
    .mockResolvedValueOnce(page([], 'empty', 0));
  const document = await runToolContract(getDocument, { ...paperLookup, questionNumber });
  const activities = await runToolContract(searchActivities, { ...activityLookup, questionNumber });
  for (const result of [document, activities]) {
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { questionNumber },
      guidance: expect.stringContaining('questionNumber'),
    });
  }
  for (const [url] of fetchDip.mock.calls.slice(1))
    expect(url.searchParams.getAll('f.frage_nummer')).toEqual([native]);
});

it.each([
  ['ST 16776/24', '16776/24', 'COM/2024/576', '2024', '576', ''],
  ['st 016776/24 INIT', '016776/24', 'com/2024/0576 FINAL', '2024', '0576', ''],
  ['ST 16990/1/09 REV 1', '16990/1/09 REV 1', 'KOM(2009) 648 endg./2', '2009', '648', '/2'],
  ['ST 16990/1/09 REV 1', '16990/1/09 REV 1', 'COM/2009/648 final/2', '2009', '648', '/2'],
] as const)(
  'translates %s with %s and %s',
  async (councilDocumentNumber, council, commissionDocumentNumber, year, serial, revision) => {
    fetchDip.mockResolvedValueOnce(page([proceeding], 'one', 1));
    const request = { councilDocumentNumber, commissionDocumentNumber };
    const result = await runToolContract(searchProceedings, request);
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: request,
      items: [{ id: '77' }],
    });
    const params = fetchDip.mock.calls[0]?.[0].searchParams;
    expect(params?.getAll('f.ratsdok')).toEqual([council]);
    expect(params?.getAll('f.kom')).toEqual([
      `(${year}) ${serial} endg.${revision}`,
      `(${year})${serial} endg.${revision}`,
    ]);
  },
);

it.each([
  ['councilDocumentNumber', 'f.ratsdok', 'WK 15879/24 INIT'],
  ['councilDocumentNumber', 'f.ratsdok', 'EG 34/15'],
  ['councilDocumentNumber', 'f.ratsdok', '16990/1/09 REV 1'],
  ['commissionDocumentNumber', 'f.kom', 'COM/2024/576 final annex'],
  ['questionNumber', 'f.frage_nummer', 'Frage 53..'],
  ['questionNumber', 'f.frage_nummer', 'Frage 53 und Anlage'],
  ['questionNumber', 'f.frage_nummer', 'Frage'],
])('keeps %s literal in %s for %s', (key, param, number) => {
  expect(dipQuery('vorgang', { [key]: number }).params.getAll(param)).toEqual([number]);
});

it('advertises the DIP proceeding type for EU proposals', async () => {
  const result = await runToolContract(listReference, { topic: 'proceedingTypes' });
  expect(result.structuredContent).toMatchObject({
    examples: expect.arrayContaining([{ value: 'EU-Vorlage', englishGloss: 'EU proposal' }]),
  });
  expect(text(result)).toMatch(/EU\\?-Vorlage: EU proposal/);
  expect(fetchDip).not.toHaveBeenCalled();
});
const timestamp = { datum: date, aktualisiert: updatedAt };
const proceeding = {
  id: '77',
  titel: 'Vorlage',
  wahlperiode: 21,
  vorgangstyp: 'EU-Vorlage',
  ...timestamp,
};
const position = {
  id: '18',
  titel: 'Vorlage',
  vorgang_id: '77',
  vorgangsposition: 'Beratung',
  zuordnung: 'BT',
  ...timestamp,
};
const speech = {
  id: '31',
  titel: 'Rede',
  person_id: '42',
  aktivitaetsart: 'Rede',
  wahlperiode: 21,
  ...timestamp,
  dokumentart: 'Plenarprotokoll',
  fundstelle: { id: '5590', seite: '27680 D', anfangsseite: 27634, endseite: 27682 },
};
const paper = {
  id: '292869',
  titel: 'Anfrage',
  dokumentart: 'Drucksache',
  dokumentnummer: '21/9505',
  herausgeber: 'BT',
  ...timestamp,
  ressort: [{ titel: 'Bundesministerium der Justiz', federfuehrend: false }],
  autoren_anzahl: 18,
  autoren_anzeige: [{ id: '2134', titel: 'Martin Sichert, MdB', autor_titel: 'Martin Sichert' }],
  fundstelle: { anlagen: 'Abschrift; Stellungnahme', verteildatum: '2025-04-09' },
};

it.each([undefined, '   '])(
  'ignores an unset question filter (%s) and keeps citation metadata',
  async (questionNumber) => {
    fetchDip
      .mockResolvedValueOnce(Response.json({ ...paper, vorgangsbezug_anzahl: 131 }))
      .mockResolvedValueOnce(page([proceeding], 'one', 1))
      .mockResolvedValueOnce(
        page(
          [{ ...speech, dokumentart: 'Drucksache', fundstelle: { frage_nummer: '96, 97' } }],
          'one',
          1,
        ),
      );
    const document = await runToolContract(getDocument, {
      kind: 'paper',
      documentId: paper.id,
      mode: 'proceedings',
      ...(questionNumber !== undefined && { questionNumber }),
    });
    const activities = await runToolContract(searchActivities, {
      documentKind: 'paper',
      documentId: paper.id,
      ...(questionNumber !== undefined && { questionNumber }),
    });
    expectJsonParity(document);
    expectJsonParity(activities);
    expect(document.structuredContent).toMatchObject({ document: { linkedProceedingCount: 131 } });
    expect(activities.structuredContent).toMatchObject({
      items: [{ documentCitation: { questionNumber: '96, 97' } }],
    });
    for (const [url] of fetchDip.mock.calls)
      expect(url.searchParams.has('f.frage_nummer')).toBe(false);
    for (const result of [document, activities])
      expect(result.structuredContent).not.toHaveProperty('effectiveFilters.questionNumber');
  },
);

const compilation = {
  ...paper,
  id: '292171',
  dokumentnummer: '21/9017',
  vorgangsbezug_anzahl: 131,
  datum: '2026-11-06',
  aktualisiert: '2026-12-04T09:25:05+01:00',
};
const paperLookup = { kind: 'paper', mode: 'proceedings', documentId: compilation.id } as const;
const activityLookup = { documentKind: 'paper', documentId: compilation.id };
const question = {
  ...speech,
  id: '1815040',
  datum: compilation.datum,
  aktualisiert: compilation.aktualisiert,
  aktivitaetsart: 'Frage',
  dokumentart: 'Drucksache',
  fundstelle: { id: compilation.id, frage_nummer: '53' },
};
const answer = { ...question, id: '1815041', aktivitaetsart: 'Antwort' };

it.each([
  ['53', '292171', '21/9017', 131, '341788', '53'],
  ['96', '292549', '21/9302', 101, '342306', '96, 97'],
  ['97', '292549', '21/9302', 101, '342306', '96, 97'],
  ['96, 97', '292549', '21/9302', 101, '342306', '96, 97'],
  ['A.16', '41990', '17/11439', 37, '48911', undefined],
  ['51-53', '5319', '16/3386', 45, '4940', '51-53'],
] as const)(
  'forwards %s once per search and preserves the original paper and citation',
  async (number, id, dokumentnummer, count, proceedingId, citation) => {
    const questionNumber = ` ${number} `;
    const rows = citation ? [{ ...question, fundstelle: { id, frage_nummer: citation } }] : [];
    fetchDip
      .mockResolvedValueOnce(
        page([{ ...compilation, id, dokumentnummer, vorgangsbezug_anzahl: count }], 'one', 1),
      )
      .mockResolvedValueOnce(page([], 'one', 1))
      .mockResolvedValueOnce(page([{ ...proceeding, id: proceedingId }], 'one', 1))
      .mockResolvedValueOnce(page(rows, 'one', rows.length));
    const document = await runToolContract(getDocument, {
      kind: 'paper',
      mode: 'proceedings',
      documentNumber: `BT-Drs. ${dokumentnummer}`,
      questionNumber,
    });
    expectJsonParity(document);
    expect(document.structuredContent).not.toHaveProperty('guidance');
    expect(document.structuredContent).toMatchObject({
      document: { id, linkedProceedingCount: count },
      effectiveFilters: { questionNumber: number },
      proceedings: [{ id: proceedingId }],
    });
    const activities = await runToolContract(searchActivities, {
      documentKind: 'paper',
      documentId: id,
      questionNumber,
    });
    expectJsonParity(activities);
    expect(activities.structuredContent).toMatchObject({
      effectiveFilters: { questionNumber: number },
      items: citation ? [{ documentCitation: { questionNumber: citation } }] : [],
    });
    if (!citation)
      expect(activities.structuredContent).toMatchObject({
        guidance: expect.stringContaining('questionNumber'),
      });
    for (const [url] of fetchDip.mock.calls) {
      const lookup = url.pathname.endsWith('/drucksache');
      expect(url.searchParams.getAll('f.frage_nummer')).toEqual(lookup ? [] : [number]);
      if (!lookup) expect(url.searchParams.get('f.drucksache')).toBe(id);
    }
  },
);

it('intersects the question with a proceeding join and a local activity type', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(page([position], 'steps', 1))
    .mockResolvedValueOnce(page([question, answer], 'acts', 2))
    .mockResolvedValueOnce(page([], 'acts', 2))
    .mockResolvedValueOnce(page([], 'steps', 1));
  const result = await runToolContract(searchActivities, {
    ...activityLookup,
    proceedingId: '77',
    questionNumber: '53',
    activityType: 'antwort',
  });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({ items: [{ id: '1815041' }], totalCount: 1 });
  expect(Object.fromEntries(fetchDip.mock.calls[2]?.[0].searchParams ?? [])).toEqual({
    'f.drucksache': '292171',
    'f.frage_nummer': '53',
    'f.vorgangsposition_id': '18',
  });
});

it.each(['', '  ', undefined])(
  'omits question guidance on an unfiltered walk (%j)',
  async (questionNumber) => {
    fetchDip
      .mockResolvedValueOnce(Response.json(compilation))
      .mockResolvedValueOnce(page([], 'end', 0));
    const result = await runToolContract(getDocument, { ...paperLookup, questionNumber });
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({ found: true, proceedings: [] });
    expect(result.structuredContent).not.toHaveProperty('guidance');
  },
);

it('distinguishes empty intersections and missing papers', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(compilation))
    .mockResolvedValueOnce(page([], 'empty', 0))
    .mockResolvedValueOnce(page([], 'empty', 0))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  const document = await runToolContract(getDocument, {
    ...paperLookup,
    questionNumber: '9999999',
  });
  expectJsonParity(document);
  expect(document.structuredContent).toMatchObject({ found: true, proceedings: [], totalCount: 0 });
  expect(document.structuredContent).toMatchObject({
    guidance: expect.stringContaining('omit questionNumber'),
    effectiveFilters: { questionNumber: '9999999' },
  });
  const activities = await runToolContract(searchActivities, {
    ...activityLookup,
    questionNumber: '53',
    positionId: '704227',
  });
  expectJsonParity(activities);
  expect(activities.structuredContent).toMatchObject({
    items: [],
    guidance: expect.stringContaining('questionNumber'),
  });
  expect(fetchDip.mock.calls[2]?.[0].searchParams.get('f.vorgangsposition_id')).toBe('704227');
  const missing = await runToolContract(getDocument, {
    ...paperLookup,
    documentId: '999999999',
    questionNumber: '53',
  });
  expectJsonParity(missing);
  expect(missing.structuredContent).toMatchObject({ found: false, guidance: expect.any(String) });
  expect(missing.structuredContent).not.toHaveProperty('proceedings');
});

it('binds both continuations to the trimmed question number', async () => {
  fetchDip.mockImplementation(async (url) => {
    if (url.pathname.endsWith('/drucksache/292171')) return Response.json(compilation);
    if (url.pathname.endsWith('/vorgang'))
      return page([proceeding, { ...proceeding, id: '78' }], 'one', 2);
    return page([question, answer], 'one', 2);
  });
  for (const [tool, lookup, key, id] of [
    [getDocument, paperLookup, 'proceedings', '78'],
    [searchActivities, activityLookup, 'items', '1815041'],
  ] as const) {
    const first = await runToolContract(tool, { ...lookup, questionNumber: '53', limit: 1 });
    expectJsonParity(first);
    const cursor = continuation(first);
    for (const questionNumber of ['54', 'Frage 53.', undefined]) {
      const wrong = await runToolContract(tool, { ...lookup, questionNumber, cursor });
      expect(wrong.structuredContent).toMatchObject({
        error: { data: { reason: 'invalid_cursor' } },
      });
      expect(text(wrong)).toContain('Restart the same tool without its cursor');
    }
    const next = await runToolContract(tool, { ...lookup, questionNumber: ' 53 ', cursor });
    expectJsonParity(next);
    expect(next.structuredContent).toMatchObject({ [key]: [{ id }], totalCount: 2 });
    expect(next.structuredContent).not.toHaveProperty('nextCursor');
  }
  for (const [url] of fetchDip.mock.calls)
    if (url.pathname.endsWith('/drucksache/292171'))
      expect(url.searchParams.has('f.frage_nummer')).toBe(false);
});

it('requires a paper selection and proceedings mode before calling DIP', async () => {
  for (const args of [
    { ...paperLookup, mode: 'text' },
    { ...paperLookup, kind: 'protocol' },
  ] as const) {
    const result = await runToolContract(getDocument, { ...args, questionNumber: '53' });
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'invalid_selector' } },
    });
    expect(text(result)).toContain('questionNumber');
  }
  const missing = await runToolContract(getDocument, {
    kind: 'paper',
    mode: 'proceedings',
    questionNumber: '53',
  });
  expect(missing.structuredContent).toMatchObject({
    error: { data: { reason: 'invalid_reference' } },
  });
  expect(text(missing)).toContain('document ID');
  for (const args of [{ personId: '42' }, { ...activityLookup, documentKind: 'protocol' }]) {
    const result = await runToolContract(searchActivities, { ...args, questionNumber: '53' });
    expect(result.structuredContent).toMatchObject({ error: { code: Code.InvalidParams } });
    expect(text(result)).toContain('paper');
  }
  expect(fetchDip).not.toHaveBeenCalled();
});

it('preserves citation locators and the ordered proceedings debated at a step', async () => {
  fetchDip.mockResolvedValueOnce(Response.json(proceeding)).mockResolvedValueOnce(
    page(
      [
        {
          ...position,
          fundstelle: { frage_nummer: '96, 97', top: 25, top_zusatz: 'a' },
          mitberaten: [
            {
              id: '51',
              titel: 'Entwurf',
              vorgangstyp: 'Gesetzgebung',
              vorgangsposition: 'Beratung',
            },
            { id: '52', titel: 'Antrag', vorgangstyp: 'Antrag', vorgangsposition: 'Überweisung' },
          ],
        },
      ],
      'end',
      1,
    ),
  );
  const result = await runToolContract(getProceeding, { proceedingId: '77', limit: 1 });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    positions: [
      {
        documentCitation: { questionNumber: '96, 97', agendaItem: 25, agendaItemSuffix: 'a' },
        jointlyDebated: [
          { id: '51', title: 'Entwurf', proceedingType: 'Gesetzgebung', positionName: 'Beratung' },
          { id: '52', title: 'Antrag', proceedingType: 'Antrag', positionName: 'Überweisung' },
        ],
      },
    ],
  });
});

it('keeps raw non-page activity locators and the enclosing range', async () => {
  fetchDip
    .mockResolvedValueOnce(
      page([{ ...speech, fundstelle: { ...speech.fundstelle, seite: 'C.4', top: 25 } }], 'one', 1),
    )
    .mockResolvedValueOnce(page([], 'one', 1));
  const result = await runToolContract(searchActivities, { personId: '42' });
  expect(result.structuredContent).toMatchObject({
    items: [
      { documentCitation: { page: 'C.4', startPage: 27634, endPage: 27682, agendaItem: 25 } },
    ],
  });
  expect(
    searchActivities.output.parse(result.structuredContent).items[0]?.documentCitation,
  ).not.toHaveProperty('activityPage');
  expectJsonParity(result);
});

it('matches main person roles while enforcing term coverage on nested roles', async () => {
  fetchDip
    .mockResolvedValueOnce(
      page(
        [
          {
            id: '986',
            titel: 'Olaf Scholz',
            nachname: 'Scholz',
            funktion: ['MdB', 'Bundesmin.'],
            fraktion: ['SPD'],
            wahlperiode: [20, 21],
          },
          {
            id: '8',
            titel: 'Wrong term',
            nachname: 'Example',
            person_roles: [
              { funktion: 'MdB', wahlperiode_nummer: [20] },
              { funktion: 'MdBR', wahlperiode_nummer: [21] },
            ],
          },
          {
            id: '9',
            titel: 'Matched qualifier',
            nachname: 'Example',
            person_roles: [{ funktionszusatz: 'MdB', wahlperiode_nummer: [21] }],
          },
        ],
        'one',
        3,
      ),
    )
    .mockResolvedValueOnce(page([], 'one', 3));
  const first = await runToolContract(searchPersons, { term: 21, role: 'MdB', limit: 1 });
  expect(first.structuredContent).toMatchObject({
    items: [{ id: '986', functions: ['MdB', 'Bundesmin.'], factions: ['SPD'], terms: [20, 21] }],
  });
  const second = await runToolContract(searchPersons, {
    term: 21,
    role: 'MdB',
    cursor: continuation(first),
  });
  expect(second.structuredContent).toMatchObject({ items: [{ id: '9' }], totalCount: 2 });
  expectJsonParity(first);
  expectJsonParity(second);
});

it('derives the protocol activity start independently of step boundaries', async () => {
  fetchDip
    .mockResolvedValueOnce(page([speech], 'one', 1))
    .mockResolvedValueOnce(page([], 'one', 1));
  const result = await runToolContract(searchActivities, { personId: '42' });
  expect(result.structuredContent).toMatchObject({
    items: [
      {
        documentCitation: {
          page: '27680 D',
          activityPage: 27680,
          activityQuadrant: 'D',
          startPage: 27634,
          endPage: 27682,
        },
      },
    ],
  });
  expectJsonParity(result);
});

it('retains consent, links, note, archive and the exact activity count', async () => {
  fetchDip
    .mockResolvedValueOnce(
      Response.json({
        ...proceeding,
        zustimmungsbeduerftigkeit: ['Nein, laut Entwurf', 'Nein, laut Verkündung'],
        vorgang_verlinkung: [
          {
            id: '301520',
            titel: 'Beschlussempfehlung',
            verweisung: 'Organstreitverfahren',
            wahlperiode: 20,
          },
        ],
        mitteilung: 'Dokument liegt nicht in deutscher Sprache vor',
        archiv: 'XX/165',
      }),
    )
    .mockResolvedValueOnce(page([{ ...position, aktivitaet_anzahl: 0 }], 'end', 1))
    .mockResolvedValueOnce(page([], 'end', 1));
  const result = await runToolContract(getProceeding, { proceedingId: '77' });
  expect(result.structuredContent).toMatchObject({
    proceeding: {
      consentRequirement: ['Nein, laut Entwurf', 'Nein, laut Verkündung'],
      linkedProceedings: [
        { id: '301520', title: 'Beschlussempfehlung', relation: 'Organstreitverfahren', term: 20 },
      ],
      note: 'Dokument liegt nicht in deutscher Sprache vor',
      archiveReference: 'XX/165',
    },
    positions: [{ activityCount: 0 }],
  });
  expectJsonParity(result);
});

it('exposes the same paper metadata and independent author count on search and text reads', async () => {
  fetchDip
    .mockResolvedValueOnce(page([paper], 'one', 1))
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: 'Frage' }));
  const expected = {
    ministries: [{ name: 'Bundesministerium der Justiz', lead: false }],
    authorPreview: [{ personId: '2134', title: 'Martin Sichert, MdB', name: 'Martin Sichert' }],
    authorCount: 18,
    citation: { attachments: 'Abschrift; Stellungnahme', distributionDate: '2025-04-09' },
  };
  const search = await runToolContract(searchDocuments, {
    kind: 'paper',
    documentNumber: '21/9505',
  });
  const read = await runToolContract(getDocument, { kind: 'paper', documentId: '292869' });
  expect(search.structuredContent).toMatchObject({ items: [expected] });
  expect(read.structuredContent).toMatchObject({ document: expected, text: 'Frage' });
  expectJsonParity(search);
  expectJsonParity(read);
});

it('selects protocol activities directly and binds the document pair to its cursor', async () => {
  fetchDip
    .mockResolvedValueOnce(page([speech, { ...speech, id: '32' }], 'a1', 2))
    .mockResolvedValueOnce(page([], 'a1', 2));
  const args = {
    documentKind: 'protocol',
    documentId: '05590',
    personId: '42',
    dateFrom: date,
    term: 21,
    limit: 1,
  };
  const first = await runToolContract(searchActivities, args);
  expect(first.structuredContent).toMatchObject({
    items: [{ id: '31' }],
    effectiveFilters: { documentKind: 'protocol', documentId: '5590' },
  });
  expectJsonParity(first);
  const cursor = continuation(first);
  const wrong = await runToolContract(searchActivities, { ...args, documentKind: 'paper', cursor });
  expect(wrong.structuredContent).toMatchObject({ error: { data: { reason: 'invalid_cursor' } } });
  expect(text(wrong)).toContain('Restart the same tool without its cursor');
  const next = await runToolContract(searchActivities, { ...args, cursor, limit: 2 });
  expect(next.structuredContent).toMatchObject({ items: [{ id: '32' }], totalCount: 2 });
  expectJsonParity(next);
  expect(Object.fromEntries(fetchDip.mock.calls[0]?.[0].searchParams ?? [])).toEqual({
    'f.plenarprotokoll': '5590',
    'f.person_id': '42',
    'f.datum.start': date,
    'f.wahlperiode': '21',
  });
});

it.each([{ documentKind: 'paper' }, { documentId: '42' }])(
  'rejects an incomplete document selector with a person filter',
  async (selector) => {
    const result = await runToolContract(searchActivities, { personId: '42', ...selector });
    expect(result.structuredContent).toMatchObject({ error: { code: Code.InvalidParams } });
    expect(text(result)).toContain('Supply documentKind and documentId together');
    expect(fetchDip).not.toHaveBeenCalled();
  },
);

it('accepts the document pair on its own and returns guidance for an empty selection', async () => {
  fetchDip.mockResolvedValueOnce(page([], 'empty', 0)).mockResolvedValueOnce(page([], 'empty', 0));
  const result = await runToolContract(searchActivities, {
    documentKind: 'protocol',
    documentId: '999999999',
  });
  expect(result.structuredContent).toMatchObject({
    items: [],
    totalCount: 0,
    effectiveFilters: { documentKind: 'protocol', documentId: '999999999' },
    guidance: expect.stringContaining('document ID'),
  });
  expectJsonParity(result);
  expect(fetchDip.mock.calls[0]?.[0].searchParams.get('f.plenarprotokoll')).toBe('999999999');
});

it('intersects a paper selection with a proceeding join and keeps authored records without pages', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(page([position], 'steps', 1))
    .mockResolvedValueOnce(
      page(
        [
          {
            ...speech,
            dokumentart: 'Drucksache',
            aktivitaetsart: 'Kleine Anfrage',
            fundstelle: { id: '292869' },
          },
        ],
        'authors',
        1,
      ),
    )
    .mockResolvedValueOnce(page([], 'authors', 1))
    .mockResolvedValueOnce(page([], 'steps', 1));
  const result = await runToolContract(searchActivities, {
    documentKind: 'paper',
    documentId: '292869',
    proceedingId: '77',
    activityType: 'Kleine Anfrage',
  });
  expect(result.structuredContent).toMatchObject({
    items: [{ id: '31', documentCitation: { kind: 'paper' } }],
    totalCount: 1,
  });
  expect(
    searchActivities.output.parse(result.structuredContent).items[0]?.documentCitation,
  ).not.toHaveProperty('activityPage');
  expectJsonParity(result);
  expect(Object.fromEntries(fetchDip.mock.calls[2]?.[0].searchParams ?? [])).toEqual({
    'f.drucksache': '292869',
    'f.vorgangsposition_id': '18',
  });
});

it('tries both modern DIP Commission spellings and intersects with other filters', async () => {
  fetchDip
    .mockResolvedValueOnce(page([proceeding], 'one', 1))
    .mockResolvedValueOnce(page([], 'one', 1));
  const result = await runToolContract(searchProceedings, {
    commissionDocumentNumber: 'COM(2021) 55 final',
    councilDocumentNumber: '111/21',
    term: 21,
  });
  expect(result.structuredContent).toMatchObject({ items: [{ id: '77' }], totalCount: 1 });
  expectJsonParity(result);
  const params = fetchDip.mock.calls[0]?.[0].searchParams;
  expect(params?.getAll('f.kom')).toEqual(['(2021) 55 endg.', '(2021)55 endg.']);
  expect(params?.get('f.ratsdok')).toBe('111/21');
  expect(params?.get('f.wahlperiode')).toBe('21');
});

it.each(['(96) 93 endg.', '(2005) 305 endg./2'])(
  'passes exact DIP reference %s unchanged',
  async (reference) => {
    fetchDip
      .mockResolvedValueOnce(page([], 'empty', 0))
      .mockResolvedValueOnce(page([], 'empty', 0));
    const result = await runToolContract(searchProceedings, {
      commissionDocumentNumber: reference,
    });
    expect(result.structuredContent).toMatchObject({ items: [], totalCount: 0 });
    expectJsonParity(result);
    expect(fetchDip.mock.calls[0]?.[0].searchParams.getAll('f.kom')).toEqual([reference]);
  },
);

it('binds Commission references into continuation cursors', async () => {
  fetchDip
    .mockResolvedValueOnce(page([proceeding, { ...proceeding, id: '78' }], 'one', 2))
    .mockResolvedValueOnce(page([], 'one', 2));
  const first = await runToolContract(searchProceedings, {
    commissionDocumentNumber: '(2024) 576',
    limit: 1,
  });
  expectJsonParity(first);
  const cursor = continuation(first);
  const alias = await runToolContract(searchProceedings, {
    commissionDocumentNumber: 'COM/2024/576 final',
    cursor,
  });
  expect(alias.structuredContent).toMatchObject({ error: { data: { reason: 'invalid_cursor' } } });
  expect(text(alias)).toContain('Restart the same tool without its cursor');
  const wrong = await runToolContract(searchProceedings, {
    commissionDocumentNumber: '(2024) 577',
    cursor,
  });
  expect(wrong.structuredContent).toMatchObject({ error: { data: { reason: 'invalid_cursor' } } });
  expect(text(wrong)).toContain('Restart the same tool without its cursor');
  const second = await runToolContract(searchProceedings, {
    commissionDocumentNumber: '(2024) 576',
    cursor,
  });
  expect(second.structuredContent).toMatchObject({ items: [{ id: '78' }], totalCount: 2 });
  expectJsonParity(second);
});
